// Rotas de venda do rastreio, ligadas no worker.js:
//   POST /api-credentials/orders   — o MESMO endereço e JSON da UTMify (header x-api-token)
// Visitas: o script /r/v1.js guarda a visita no KV (v:<vid>) e põe sck=bc_<vid> nos links do checkout.
import { banco } from "./objeto.js";
import { lerPedidoUtmify } from "./utmify.js";
import { lerWebhookCakto } from "./cakto.js";
import { atribuicaoDaVenda, chavesDeBusca } from "./casamento.js";
import { montarCompra } from "./compra.js";
import { compraPeloWhatsapp } from "./whatsapp-zernio.js";
import { contar, chaveAd } from "../funil.js";
import { ehMeta } from "./resumo.js";
import { sha256, telefoneParaHash } from "./pedido.js";
import { lerConfig } from "./pixel.js";

const MAX_CORPO = 64 * 1024;
// Compra mandada uma vez por pedido (pendente e depois aprovada não duplica, nem passado o prazo de 48 h da Meta).
const chaveCompraEnviada = (p) => `compra:ok:${String(p.plataforma).trim().toLowerCase()}:${p.pedidoId}`;
const VID = /^[a-f0-9]{32}$/;

const json = (dados, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// Acha a visita da venda: 1) pelo vid que o script pôs no link do checkout (sck=bc_<vid>, ou o vid no sck/callback);
// 2) sem isso, pelo e-mail ou telefone que a pessoa deixou num formulário da página (evento Lead do script).
async function casarVisita(env, pedido, util) {
  const sck = pedido.rastreio.sck || "";
  let vid = sck.startsWith("bc_") ? sck.slice(3) : sck, como = "visita";
  if (!VID.test(vid)) {
    vid = null;
    const email = pedido.cliente && pedido.cliente.email, tel = telefoneParaHash(pedido.cliente && pedido.cliente.telefone);
    if (email) vid = await env.VISITAS.get(`lead:em:${await sha256(String(email).trim().toLowerCase())}`);
    if (!vid && tel) vid = await env.VISITAS.get(`lead:ph:${await sha256(tel)}`);
    if (!vid || !VID.test(vid)) return null;
    como = "lead";
  }
  const v = await util.lerVisita(env, vid);
  if (!v || !v.ts) return null;
  return {
    como,
    visitante: { id: vid, leadId: vid, atualizadoEm: new Date(v.ts), ultimoToque: v.utms || null, primeiroToque: null },
    capi: { leadId: vid, fbp: v.fbp || null, fbc: v.fbc || null, ip: v.ip || null, userAgent: v.ua || null, urlDeEntrada: v.url || null },
  };
}

// opcoes.enviarCompra: chave do checkout (webhook ou credencial) "mandar a Compra à Meta". Desligada = só grava.
// Sem a opção, vale o interruptor antigo RASTREIO_ENVIAR_COMPRA. opcoes.capiPeloFluxoAtual: Cakto (worker.js já manda).
export async function gravar(env, pedido, entrada, util, opcoes = {}) {
  const chaves = await chavesDeBusca(pedido);
  const casado = await casarVisita(env, pedido, util);
  const atribuicao = atribuicaoDaVenda(pedido, casado && casado.visitante);
  let capiStatus = "desligado";
  let capiDetalhe = null;
  let evento = null;
  const enviar = typeof opcoes.enviarCompra === "boolean" ? opcoes.enviarCompra : env.RASTREIO_ENVIAR_COMPRA === "1";
  if (opcoes.capiPeloFluxoAtual) {
    capiStatus = "fluxo_atual"; // o webhookCakto do worker.js já manda o Purchase; mandar de novo duplicaria
  } else if (enviar && (pedido.status === "pago" || pedido.status === "aguardando")) {
    // aba Pixel: venda pendente também manda a Compra (se ligado) e o IP pode não ir.
    const cfg = env.VISITAS ? await lerConfig(env) : null;
    const pendente = Boolean(cfg && cfg.compra.pendentes);
    if (pedido.status === "pago" || pendente) {
      const jaFoi = env.VISITAS && await env.VISITAS.get(chaveCompraEnviada(pedido)).catch(() => null);
      if (jaFoi) { capiStatus = "enviado"; capiDetalhe = "Compra já mandada quando a venda estava pendente"; }
      else {
        evento = await montarCompra({ pedido, visitante: casado && casado.capi, utms: atribuicao, valor: (cfg && cfg.compra.valor) || (env.RASTREIO_VALOR_DA_COMPRA === "comissao" ? "comissao" : "total"), pendente, ip: cfg ? cfg.compra.ip : "visita" });
        capiStatus = "pendente";
      }
    } else capiStatus = "nao_se_aplica";
  } else if (pedido.status !== "pago") {
    capiStatus = "nao_se_aplica";
  }
  const r = await banco(env, "registrar", {
    pedido,
    extras: { entrada, emailSha256: chaves.emailSha256, telefoneSha256: chaves.telefoneSha256, atribuicao,
      visitaId: casado && casado.visitante.id, casouPor: casado ? casado.como : null, capiStatus, capiDetalhe },
  });
  // Funil: Pix gerado (pedido novo aguardando no Pix) conta no dia e no anúncio da visita casada.
  if (r && r.novo && pedido.status === "aguardando" && pedido.metodo === "pix") {
    const ad = ehMeta(atribuicao) ? chaveAd(atribuicao.utm_content) : null;
    await contar(env, "pix", ad && `${ad}|pix`).catch(() => {});
  }
  if (evento && r.gravado) {
    const ok = env.META_TOKEN ? await util.capi(env, evento).then((r) => r === true, () => false) : null;
    if (ok && env.VISITAS) await env.VISITAS.put(chaveCompraEnviada(pedido), "1", { expirationTtl: 60 * 86400 }).catch(() => {});
    await banco(env, "marcar", { plataforma: pedido.plataforma, pedidoId: pedido.pedidoId, capiStatus: ok === null ? "sem_token" : ok ? "enviado" : "falhou" });
  }
  // Conversa de WhatsApp que veio de anúncio: a Compra também vai pelo canal do WhatsApp (whatsapp-zernio.js).
  if (enviar && pedido.status === "pago" && r && r.gravado && opcoes.origem) await compraPeloWhatsapp(env, pedido, opcoes.origem, util);
  return r;
}

// POST /api-credentials/orders — respostas no estilo da UTMify.
export async function apiUtmify(req, env, ctx, util) {
  if (req.method !== "POST") return json({ message: "METHOD_NOT_ALLOWED" }, 405);
  if (!env.RASTREIO) return json({ message: "UNAVAILABLE" }, 503);
  const entrada = await banco(env, "entrada-achar", { token: req.headers.get("x-api-token") || "" });
  if (!entrada) return json({ message: "API_CREDENTIAL_NOT_FOUND" }, 401);
  const cru = await req.text();
  if (cru.length > MAX_CORPO) return json({ message: "PAYLOAD_TOO_LARGE" }, 413);
  let corpo;
  try { corpo = JSON.parse(cru); } catch { return json({ message: "INVALID_JSON" }, 400); }
  const lido = lerPedidoUtmify(corpo);
  if (!lido.ok) return json({ message: "INVALID_BODY", errors: lido.erros.map((e) => ({ field: e.campo, message: e.mensagem })) }, 400);
  const info = { origem: `api:${entrada.provedor}`, evento: corpo.status, pedidoId: lido.pedido.pedidoId, produto: (lido.pedido.produtos[0] || {}).nome || null, valorCents: lido.pedido.totalCentavos, statusLido: lido.pedido.status };
  if (lido.pedido.teste) { await anotarEvento(env, { ...info, resultado: "ignorado", detalhe: "pedido de teste" }); return json({ OK: true, test: true }); }
  const r = await gravar(env, lido.pedido, `api:${entrada.provedor}:${entrada.id}`, util, { enviarCompra: Boolean(entrada.enviar_compra), origem: new URL(req.url).origin }); // só a chave da credencial decide
  await anotarEvento(env, { ...info, ...resultadoDe(r, lido.pedido.status) });
  return json({ OK: true });
}

// Registro de tudo que chega (tela Eventos). Nunca lança.
export async function anotarEvento(env, e) {
  if (!env.RASTREIO) return;
  try { await banco(env, "evento", e); } catch (err) { console.error("evento", err && err.message); }
}
// Campos básicos de um webhook da Cakto, para o registro (sem dados do comprador).
export function infoCakto(corpo) {
  const d = Array.isArray(corpo && corpo.data) ? corpo.data[0] : corpo && corpo.data;
  const o = d && typeof d === "object" ? d : {};
  const v = Number(String(o.amount ?? o.baseAmount ?? "").replace(",", "."));
  return { origem: "cakto", evento: corpo && corpo.event, pedidoId: o.id || null, produto: (o.product && o.product.name) || o.productName || null, valorCents: Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null };
}
const resultadoDe = (r, status) => (!r.gravado ? { resultado: "repetido", detalhe: `status ${status} não substitui ${r.statusAnterior}` } : r.novo ? { resultado: "gravado" } : { resultado: "atualizado", detalhe: r.statusAnterior && r.statusAnterior !== status ? `${r.statusAnterior} → ${status}` : "mesmo status" });

// Chamado pelo webhookCakto (worker.js) depois de validar a assinatura. Nunca lança: o fluxo atual segue.
export async function registrarDaCakto(env, corpo, util) {
  if (!env.RASTREIO) return;
  const info = infoCakto(corpo);
  try {
    const lido = lerWebhookCakto(corpo);
    if (lido.tipo !== "pedido") { await anotarEvento(env, { ...info, resultado: lido.tipo === "invalido" ? "erro" : "ignorado", detalhe: lido.motivo || (lido.erros || []).map((e) => `${e.campo}: ${e.mensagem}`).join("; ") }); return; }
    const r = await gravar(env, lido.pedido, "webhook:cakto", util, { capiPeloFluxoAtual: true });
    await anotarEvento(env, { ...info, statusLido: lido.pedido.status, ...resultadoDe(r, lido.pedido.status) });
  } catch (err) {
    console.error("rastreio cakto", err && err.message);
    await anotarEvento(env, { ...info, resultado: "erro", detalhe: String((err && err.message) || err) });
  }
}
