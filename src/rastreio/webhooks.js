// Webhooks das plataformas de venda (14/12): POST /wh/<id>, onde <id> é o segredo gerado ao criar o webhook
// na tela Integrações > Webhooks. Cada plataforma manda um JSON diferente; aqui ele vira o PedidoNormalizado
// (pedido.js) e é gravado pelo mesmo caminho da Cakto e da API (gravar, em rotas.js).
// Formatos: documentação pública de cada plataforma (Kiwify, Hotmart 2.0, PerfectPay, TMB, Cakto, Ticto 2.0).
// Cakto (16/12): mesmo leitor do webhook antigo (cakto.js); confere a assinatura x-cakto-signature ou o campo secret.
// Kirvano ficou de fora: não achei o formato do corpo em fonte oficial.
// A Compra vai à Meta (com as UTMs) só quando a chave do webhook está ligada (Integrações > Webhooks > ⋮).
// Cada leitor devolve { tipo: "pedido", pedido, info } | { tipo: "ignorar", motivo, info } | { tipo: "invalido", motivo, info }.
import { banco } from "./objeto.js";
import { anotarEvento, gravar, infoCakto } from "./rotas.js";
import { lerWebhookCakto } from "./cakto.js";
import { hmacHex } from "../util.js";
import { normalizarEmail, normalizarRastreio, textoOuNulo } from "./pedido.js";

export const PLATAFORMAS = {
  cakto: { nome: "Cakto", token: "Chave secreta do webhook", dica: "A mesma chave secreta que a Cakto mostra no webhook. O Batfy confere a assinatura (ou o campo secret) de cada envio." },
  kiwify: { nome: "Kiwify", token: "Token do webhook", dica: "O Batfy confere a assinatura ?signature que a Kiwify põe na URL." },
  hotmart: { nome: "Hotmart", token: "Hottok", dica: "O Batfy confere o cabeçalho X-HOTMART-HOTTOK. Use a versão 2.0.0 do webhook." },
  perfectpay: { nome: "PerfectPay", token: "Token público", dica: "O Batfy confere o campo token do corpo. Formato do PostBack: PerfectPay." },
  tmb: { nome: "TMB", token: "Valor do cabeçalho", dica: "Na TMB use Chave = x-webhook-secret e Valor = o mesmo texto daqui. Use o webhook de Vendas." },
  ticto: { nome: "Ticto", token: "Token do webhook", dica: "Na Ticto (Tictools > Webhooks) use a versão 2.0 e o formato JSON, e cole aqui o token que ela mostra no webhook. Depois cole lá a URL gerada aqui." },
};
export const LIMITE_CORPO = 1024 * 1024;
const ID = /^[a-f0-9]{32}$/;

const json = (dados, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// ---------- utilidades ----------
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
// Decimal (reais) → centavos. Aceita "97,00".
function centavosDeDecimal(v) {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
const centavosInteiros = (v) => (Number.isInteger(v) && v >= 0 ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);

// Datas sem fuso são de Brasília (-03:00): "YYYY-MM-DD HH:mm", "YYYY-MM-DD HH:mm:ss", ISO sem Z.
// Número = ms desde 1970 (Hotmart).
export function dataDaPlataforma(v, reserva = null) {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return new Date(v < 1e11 ? v * 1000 : v);
  if (typeof v !== "string" || !v.trim()) return reserva;
  let t = v.trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/.exec(t);
  if (m) t = `${m[1]}T${m[2]}${(m[3] || ":00").slice(0, 7)}-03:00`;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? new Date(ms) : reserva;
}

const cliente = (nome, email, telefone, documento, pais, ip) => ({
  nome: textoOuNulo(nome), email: normalizarEmail(email), telefone: textoOuNulo(telefone), documento: textoOuNulo(documento),
  pais: typeof pais === "string" && /^[a-z]{2}$/i.test(pais.trim()) ? pais.trim().toUpperCase() : null, ip: textoOuNulo(ip),
});

function montar({ plataforma, pedidoId, status, metodo, criadoEm, aprovadoEm, reembolsadoEm, moeda, total, taxa = null, comissao = null, cli, produto, rastreio, agora }) {
  return {
    plataforma, pedidoId, status, metodo,
    criadoEm: criadoEm || agora,
    aprovadoEm: status === "pago" ? aprovadoEm || agora : aprovadoEm || null,
    reembolsadoEm: status === "reembolsado" || status === "chargeback" ? reembolsadoEm || agora : null,
    moeda: typeof moeda === "string" && /^[A-Z]{3}$/.test(moeda) ? moeda : "BRL",
    totalCentavos: total, taxaCentavos: taxa, comissaoCentavos: comissao,
    cliente: cli,
    produtos: [{ id: produto.id || "desconhecido", nome: produto.nome || "Produto", planoId: produto.planoId || null, planoNome: produto.planoNome || null, quantidade: produto.quantidade || 1, precoCentavos: total }],
    rastreio, teste: false,
  };
}

// ---------- Kiwify ----------
const KIWIFY_EVENTO = { billet_created: "aguardando", pix_created: "aguardando", order_approved: "pago", order_rejected: "recusado", order_refunded: "reembolsado", chargeback: "chargeback" };
const KIWIFY_STATUS = { waiting_payment: "aguardando", paid: "pago", refused: "recusado", refunded: "reembolsado", chargedback: "chargeback" };
const KIWIFY_METODO = { pix: "pix", credit_card: "cartao", boleto: "boleto", billet: "boleto" };

export function lerKiwify(c, agora = new Date()) {
  const evento = textoOuNulo(c.webhook_event_type);
  const com = obj(c.Commissions), prod = obj(c.Product), cu = obj(c.Customer);
  const info = { evento: evento || c.order_status || null, pedidoId: textoOuNulo(c.order_id), produto: textoOuNulo(prod.product_name), valorCents: centavosInteiros(com.charge_amount) };
  if (evento && evento.startsWith("subscription_")) return { tipo: "ignorar", motivo: `evento ${evento} é de assinatura, não de pedido`, info };
  const status = evento ? KIWIFY_EVENTO[evento] : KIWIFY_STATUS[c.order_status];
  if (!status) return { tipo: "ignorar", motivo: `evento ${evento || c.order_status || "?"} não é pedido`, info };
  if (!info.pedidoId || info.valorCents === null) return { tipo: "invalido", motivo: "sem order_id ou sem Commissions.charge_amount", info };
  const plano = obj(obj(c.Subscription).plan);
  const pedido = montar({
    plataforma: "Kiwify", pedidoId: info.pedidoId, status, agora,
    metodo: KIWIFY_METODO[String(c.payment_method || "").toLowerCase()] || "outro",
    criadoEm: dataDaPlataforma(c.created_at), aprovadoEm: dataDaPlataforma(c.approved_date), reembolsadoEm: dataDaPlataforma(c.refunded_at),
    moeda: com.currency, total: info.valorCents, taxa: centavosInteiros(com.kiwify_fee), comissao: centavosInteiros(com.my_commission),
    cli: cliente(cu.full_name || cu.first_name, cu.email, cu.mobile, cu.CPF || cu.cnpj, cu.country, cu.ip),
    produto: { id: textoOuNulo(prod.product_id), nome: info.produto, planoId: textoOuNulo(plano.id), planoNome: textoOuNulo(plano.name) },
    rastreio: normalizarRastreio(c.TrackingParameters),
  });
  return { tipo: "pedido", pedido, info: { ...info, statusLido: status } };
}

// ---------- Hotmart (webhook 2.0.0) ----------
const HOTMART_EVENTO = {
  PURCHASE_APPROVED: "pago", PURCHASE_COMPLETE: "pago", PURCHASE_BILLET_PRINTED: "aguardando",
  PURCHASE_CANCELED: "recusado", PURCHASE_EXPIRED: "recusado", PURCHASE_REFUNDED: "reembolsado", PURCHASE_CHARGEBACK: "chargeback",
};
const HOTMART_METODO = { CREDIT_CARD: "cartao", BILLET: "boleto", PIX: "pix", PAYPAL: "paypal" };
// Separador que a UTMify usa no xcod da Hotmart: FB<sep>campanha|id<sep>conjunto|id<sep>anúncio|id<sep>posicionamento.
export const SEPARADOR_XCOD = "hQwK21wXxR";

export function lerXcod(xcod) {
  if (typeof xcod !== "string" || !xcod.includes(SEPARADOR_XCOD)) return {};
  const [utm_source, utm_campaign, utm_medium, utm_content, utm_term] = xcod.split(SEPARADOR_XCOD);
  return normalizarRastreio({ utm_source, utm_campaign, utm_medium, utm_content, utm_term });
}

export function lerHotmart(c, agora = new Date()) {
  const evento = textoOuNulo(c.event);
  const d = obj(c.data), p = obj(d.purchase), prod = obj(d.product), b = obj(d.buyer), preco = obj(p.full_price);
  const info = { evento, pedidoId: textoOuNulo(p.transaction), produto: textoOuNulo(prod.name), valorCents: centavosDeDecimal(preco.value) };
  const status = HOTMART_EVENTO[evento];
  if (!status) return { tipo: "ignorar", motivo: `evento ${evento || "?"} não é pedido`, info };
  if (!info.pedidoId || info.valorCents === null) return { tipo: "invalido", motivo: "sem data.purchase.transaction ou sem full_price.value", info };
  const comissoes = Array.isArray(d.commissions) ? d.commissions.map(obj) : [];
  const fonte = (s) => { const x = comissoes.find((k) => k.source === s); return x ? centavosDeDecimal(x.value) : null; };
  const origem = obj(p.origin), oferta = obj(p.offer);
  const rastreio = { ...lerXcod(origem.xcod), ...normalizarRastreio({ src: origem.src, sck: origem.sck }) };
  const pedido = montar({
    plataforma: "Hotmart", pedidoId: info.pedidoId, status, agora,
    metodo: HOTMART_METODO[String(obj(p.payment).type || "").toUpperCase()] || "outro",
    criadoEm: dataDaPlataforma(p.order_date), aprovadoEm: dataDaPlataforma(p.approved_date), reembolsadoEm: dataDaPlataforma(c.creation_date),
    moeda: preco.currency_value, total: info.valorCents, taxa: fonte("MARKETPLACE"), comissao: fonte("PRODUCER"),
    cli: cliente(b.name, b.email, b.checkout_phone, b.document, obj(b.address).country_iso || obj(p.checkout_country).iso, null),
    produto: { id: textoOuNulo(prod.id), nome: info.produto, planoId: textoOuNulo(oferta.code), planoNome: textoOuNulo(oferta.name) },
    rastreio,
  });
  return { tipo: "pedido", pedido, info: { ...info, statusLido: status } };
}

// ---------- PerfectPay (PostBack formato "PerfectPay") ----------
// 3 = em análise conta como aguardando; 4 (disputa), 12 (carrinho abandonado), 15 (cancelado-regerado), 0: ignorados.
const PERFECTPAY_STATUS = { 1: "aguardando", 2: "pago", 3: "aguardando", 5: "recusado", 6: "recusado", 7: "reembolsado", 9: "chargeback", 13: "recusado" };
const PERFECTPAY_METODO = { 1: "cartao", 2: "boleto", 7: "pix", credit_card: "cartao", billet: "boleto", pix: "pix" };

export function lerPerfectpay(c, agora = new Date()) {
  const n = Number(c.sale_status_enum);
  const prod = obj(c.product), plano = obj(c.plan), cu = obj(c.customer);
  const info = { evento: textoOuNulo(c.sale_status_enum_key) || textoOuNulo(c.sale_status_enum), pedidoId: textoOuNulo(c.code), produto: textoOuNulo(prod.name), valorCents: centavosDeDecimal(c.sale_amount) };
  const status = PERFECTPAY_STATUS[n];
  if (!status) return { tipo: "ignorar", motivo: `status ${info.evento || "?"} não é pedido`, info };
  if (!info.pedidoId || info.valorCents === null) return { tipo: "invalido", motivo: "sem code ou sem sale_amount", info };
  const comissoes = Array.isArray(c.commission) ? c.commission.map(obj) : [];
  const taxa = comissoes.find((k) => Number(k.affiliation_type_enum) === 0);
  const produtor = comissoes.find((k) => k.affiliation_type_enum_key === "producer" || Number(k.affiliation_type_enum) === 1);
  const telefone = cu.phone_formated_ddi || [cu.phone_extension, cu.phone_area_code, cu.phone_number].filter(Boolean).join("") || null;
  const quantidade = Number.isInteger(Number(plano.quantity)) && Number(plano.quantity) > 0 ? Number(plano.quantity) : Number.isInteger(c.quantity) && c.quantity > 0 ? c.quantity : 1;
  const pedido = montar({
    plataforma: "PerfectPay", pedidoId: info.pedidoId, status, agora,
    metodo: PERFECTPAY_METODO[c.payment_type_enum_key] || PERFECTPAY_METODO[Number(c.payment_type_enum)] || "outro",
    criadoEm: dataDaPlataforma(c.date_created), aprovadoEm: dataDaPlataforma(c.date_approved), reembolsadoEm: null,
    moeda: c.currency_enum_key, total: info.valorCents, taxa: taxa ? centavosDeDecimal(taxa.commission_amount) : null, comissao: produtor ? centavosDeDecimal(produtor.commission_amount) : null,
    cli: cliente(cu.full_name, cu.email, telefone, cu.identification_number, cu.country, cu.ip),
    produto: { id: textoOuNulo(prod.code), nome: info.produto, planoId: textoOuNulo(plano.code), planoNome: textoOuNulo(plano.name), quantidade },
    rastreio: normalizarRastreio(c.metadata),
  });
  return { tipo: "pedido", pedido, info: { ...info, statusLido: status } };
}

// ---------- TMB (webhook de Vendas) ----------
// Efetivado = pagou a entrada do boleto parcelado; Cancelado = cancelou depois de pagar (vira reembolso).
const TMB_STATUS = { efetivado: "pago", cancelado: "reembolsado" };

export function lerTmb(c, agora = new Date()) {
  const info = { evento: textoOuNulo(c.status_pedido), pedidoId: textoOuNulo(c.pedido), produto: textoOuNulo(c.lancamento), valorCents: centavosDeDecimal(c.valor_total) };
  if (c.fase_checkout !== undefined) return { tipo: "ignorar", motivo: "webhook de Etapas do Checkout (não é venda)", info: { ...info, evento: textoOuNulo(c.fase_checkout) } };
  const status = TMB_STATUS[String(c.status_pedido || "").trim().toLowerCase()];
  if (!status) return { tipo: "ignorar", motivo: `status_pedido ${info.evento || "?"} não é venda`, info };
  if (!info.pedidoId || info.valorCents === null) return { tipo: "invalido", motivo: "sem pedido ou sem valor_total", info };
  // Último toque primeiro (utm_last_*), como o resto do painel; a TMB não manda utm_term, src nem sck.
  const ult = (k) => (textoOuNulo(c[`utm_last_${k}`]) ? c[`utm_last_${k}`] : c[`utm_${k}`]);
  const pedido = montar({
    plataforma: "TMB", pedidoId: info.pedidoId, status, agora, metodo: "boleto",
    criadoEm: dataDaPlataforma(c.criado_em), aprovadoEm: dataDaPlataforma(c.data_efetivado), reembolsadoEm: null,
    moeda: "BRL", total: info.valorCents, taxa: null, comissao: null, // taxa_administracao: unidade não confirmada (% ou R$)
    cli: cliente(c.cliente, c.email, c.telefone_ativo, c.documento, c.endereco_pais, null),
    produto: { id: textoOuNulo(c.lancamento_id), nome: info.produto, planoId: textoOuNulo(c.code), planoNome: textoOuNulo(c.titulo) },
    rastreio: normalizarRastreio({ utm_source: ult("source"), utm_medium: ult("medium"), utm_campaign: ult("campaign"), utm_content: ult("content") }),
  });
  return { tipo: "pedido", pedido, info: { ...info, statusLido: status } };
}

// ---------- Ticto (webhook 2.0, JSON) ----------
// Valores em centavos inteiros (order.paid_amount, marketplace_commission, producer.amount).
// Carrinho abandonado, trial e eventos de assinatura não são pedido: ignorados.
// A Ticto manda "Não Informado" nas UTMs vazias: isso não pode virar nome de campanha no painel.
const TICTO_STATUS = {
  authorized: "pago", refused: "recusado", refunded: "reembolsado", chargeback: "chargeback",
  pix_created: "aguardando", bank_slip_created: "aguardando", bank_slip_delayed: "aguardando",
  waiting_payment: "aguardando", pix_expired: "recusado",
};
const TICTO_METODO = { pix: "pix", credit_card: "cartao", bank_slip: "boleto" };

export function lerTicto(c, agora = new Date()) {
  const ordem = obj(c.order), item = obj(c.item), cu = obj(c.customer);
  const info = { evento: textoOuNulo(c.status), pedidoId: textoOuNulo(ordem.hash) || textoOuNulo(ordem.id), produto: textoOuNulo(item.product_name), valorCents: centavosInteiros(ordem.paid_amount) };
  const status = TICTO_STATUS[String(c.status || "").trim().toLowerCase()];
  if (!status) return { tipo: "ignorar", motivo: `status ${info.evento || "?"} não é pedido`, info };
  if (!info.pedidoId || info.valorCents === null) return { tipo: "invalido", motivo: "sem order.hash/order.id ou sem order.paid_amount", info };
  // Comissão de quem recebe este webhook (commission_type); taxa = comissão da Ticto.
  const dono = { producer: obj(c.producer), affiliate: obj((Array.isArray(c.affiliates) ? c.affiliates : [])[0]), coproducer: obj((Array.isArray(c.coproducers) ? c.coproducers : [])[0]) }[c.commission_type] || {};
  const fone = obj(cu.phone);
  const telefone = [fone.ddi, fone.ddd, fone.number].filter((v) => textoOuNulo(v)).join("") || c.telefone || [c.phone_local_code_customer, c.phone_number_customer].filter((v) => textoOuNulo(v)).join("") || null;
  const paisBruto = textoOuNulo(obj(cu.address).country);
  const pais = paisBruto && /^(brasil|brazil)$/i.test(paisBruto) ? "BR" : paisBruto;
  const semVazio = (o) => Object.fromEntries(Object.entries(obj(o)).filter(([, v]) => typeof v !== "string" || !/^n[aã]o informado$/i.test(v.trim())));
  const quantidade = Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  const pedido = montar({
    plataforma: "Ticto", pedidoId: info.pedidoId, status, agora,
    metodo: TICTO_METODO[String(c.payment_method || "").toLowerCase()] || "outro",
    criadoEm: dataDaPlataforma(ordem.order_date),
    aprovadoEm: status === "pago" ? dataDaPlataforma(c.status_date) : null,
    reembolsadoEm: status === "reembolsado" || status === "chargeback" ? dataDaPlataforma(c.status_date) : null,
    moeda: "BRL", total: info.valorCents, taxa: centavosInteiros(c.marketplace_commission), comissao: centavosInteiros(dono.amount),
    cli: cliente(cu.name, cu.email, telefone, cu.cpf || cu.cnpj, pais, null),
    produto: { id: textoOuNulo(item.product_id), nome: info.produto, planoId: textoOuNulo(item.offer_code) || textoOuNulo(item.offer_id), planoNome: textoOuNulo(item.offer_name), quantidade },
    rastreio: normalizarRastreio({ ...semVazio(obj(c.url_params).query_params), ...semVazio(c.tracking) }),
  });
  return { tipo: "pedido", pedido, info: { ...info, statusLido: status } };
}

export function lerCakto(corpo) {
  return { ...lerWebhookCakto(corpo), info: infoCakto(corpo) };
}

export const LEITORES = { cakto: lerCakto, kiwify: lerKiwify, hotmart: lerHotmart, perfectpay: lerPerfectpay, tmb: lerTmb, ticto: lerTicto };

// ---------- autenticação extra (opcional, por plataforma) ----------
function iguais(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function hmacSha1Hex(chave, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Sem token cadastrado, o segredo da URL basta.
export async function tokenConfere(plataforma, token, { req, url, cru, corpo }) {
  if (!token) return false; // sem chave cadastrada, qualquer um poderia mandar venda falsa
  if (plataforma === "cakto") {
    const assinatura = req.headers.get("x-cakto-signature"), ts = req.headers.get("x-cakto-timestamp");
    if (assinatura || ts) {
      // Veio assinada: tem que bater e ser recente (5 min), senão alguém reenvia uma requisição antiga.
      const segundos = Number(ts) > 1e12 ? Number(ts) / 1000 : Number(ts);
      if (!assinatura || !Number.isFinite(segundos) || Math.abs(Date.now() / 1000 - segundos) > 300) return false;
      return iguais(assinatura, `v1=${await hmacHex(token, `${ts}.${cru}`)}`);
    }
    return iguais(String((corpo && corpo.secret) || ""), token);
  }
  if (plataforma === "kiwify") return iguais(String(url.searchParams.get("signature") || "").toLowerCase(), await hmacSha1Hex(token, cru));
  if (plataforma === "hotmart") return iguais(req.headers.get("x-hotmart-hottok") || "", token);
  if (plataforma === "perfectpay") return iguais(typeof corpo.token === "string" ? corpo.token : "", token);
  if (plataforma === "tmb") return iguais(req.headers.get("x-webhook-secret") || "", token);
  if (plataforma === "ticto") return iguais(typeof corpo.token === "string" ? corpo.token : "", token);
  return false;
}

// ---------- receptor público POST /wh/<id> ----------
function resultadoDe(r, status) {
  if (!r.gravado) return { resultado: "duplicado", detalhe: `status ${status} não substitui ${r.statusAnterior}` };
  if (r.novo) return { resultado: "gravado" };
  if (r.statusAnterior === status) return { resultado: "duplicado", detalhe: "pedido já gravado com este status" };
  return { resultado: "atualizado", detalhe: `${r.statusAnterior} → ${status}` };
}

export async function receberWebhook(req, env, url, util) {
  const naoAchou = () => new Response("Não encontrado", { status: 404 });
  const id = url.pathname.split("/")[2] || "";
  if (req.method !== "POST" || !ID.test(id)) return naoAchou();
  if (!env.RASTREIO) return json({ ok: false }, 503);
  const wh = await banco(env, "webhook-achar", { id });
  if (!wh || !wh.ativo || !LEITORES[wh.plataforma]) return naoAchou();
  if (Number(req.headers.get("content-length")) > LIMITE_CORPO) return json({ ok: false, erro: "corpo grande demais" }, 413);
  const cru = await req.text();
  if (cru.length > LIMITE_CORPO) return json({ ok: false, erro: "corpo grande demais" }, 413);
  let corpo;
  try { corpo = JSON.parse(cru); } catch { return json({ ok: false, erro: "JSON inválido" }, 400); }
  const origem = wh.plataforma;
  if (Array.isArray(corpo)) {
    // TMB Financeiro (lista de parcelas) e afins: não é venda.
    await banco(env, "webhook-recebido", { id });
    await anotarEvento(env, { origem, evento: "lista", resultado: "ignorado", detalhe: "corpo em lista (ex.: webhook Financeiro da TMB): não é venda" });
    return json({ ok: true, ignorado: true });
  }
  if (!corpo || typeof corpo !== "object") return json({ ok: false, erro: "esperado um objeto JSON" }, 400);
  if (!(await tokenConfere(origem, wh.token_plataforma, { req, url, cru, corpo }))) {
    await anotarEvento(env, { origem, resultado: "recusado", detalhe: "token da plataforma não confere" });
    return json({ ok: false, erro: "token inválido" }, 401);
  }
  await banco(env, "webhook-recebido", { id });
  let lido = { info: {} };
  try {
    lido = LEITORES[origem](corpo);
    const base = { origem, ...lido.info };
    if (lido.tipo !== "pedido") {
      await anotarEvento(env, { ...base, resultado: lido.tipo === "invalido" ? "erro" : "ignorado", detalhe: lido.motivo });
      return json({ ok: true, ignorado: true });
    }
    const r = await gravar(env, lido.pedido, `webhook:${origem}:${id.slice(0, 6)}`, util, { enviarCompra: Boolean(wh.enviar_compra), origem: url.origin });
    await anotarEvento(env, { ...base, ...resultadoDe(r, lido.pedido.status) });
    return json({ ok: true });
  } catch (err) {
    console.error("webhook", origem, err && err.message);
    await anotarEvento(env, { origem, ...lido.info, resultado: "erro", detalhe: String((err && err.message) || err) });
    return json({ ok: false, erro: "falha ao gravar" }, 500);
  }
}
