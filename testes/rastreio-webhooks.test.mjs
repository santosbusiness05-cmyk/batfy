// Webhooks das plataformas (POST /wh/<id>): leitores com os exemplos mínimos do doc
// (formatos públicos de cada plataforma), receptor com SQLite real e a aba Webhooks.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { RastreioDB, banco } from "../src/rastreio/objeto.js";
import { lerKiwify, lerHotmart, lerPerfectpay, lerTmb, lerTicto, lerXcod, hmacSha1Hex, receberWebhook, LIMITE_CORPO } from "../src/rastreio/webhooks.js";
import { dadosIntegracoes, htmlIntegracoes, acaoWebhooks, UTM_META } from "../src/rastreio/integracoes.js";
import worker from "../src/worker.js";

function envFalso(extra = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) };
  const objeto = new RastreioDB({ storage: { sql } });
  const m = new Map();
  return {
    RASTREIO: { idFromName: () => "principal", get: () => ({ fetch: (url, init) => objeto.fetch(new Request(url, init)) }) },
    VISITAS: { async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } },
    ...extra,
  };
}
let capiChamada = 0;
const util = { lerVisita: async () => null, capi: async () => { capiChamada += 1; return true; } };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- exemplos mínimos do doc ----------
const kiwify = () => ({
  order_id: "00000000-0000-4000-8000-000000000001", order_ref: "KVabc12", order_status: "paid", webhook_event_type: "order_approved",
  payment_method: "pix", installments: 1, created_at: "2026-12-14 10:20", approved_date: "2026-12-14 10:22", refunded_at: null,
  Product: { product_id: "11111111-2222-4333-8444-555555555555", product_name: "Curso Exemplo" },
  Customer: { full_name: "Maria Teste", first_name: "Maria", email: "maria@example.com", mobile: "+5511999990000", CPF: "00000000000", cnpj: null, country: "br", ip: "203.0.113.10" },
  Commissions: { currency: "BRL", charge_amount: 9700, product_base_price: 9700, kiwify_fee: 1037, my_commission: 8663, funds_status: "waiting" },
  TrackingParameters: { utm_source: "FB", utm_medium: "conjunto-01", utm_campaign: "campanha-01", utm_content: "anuncio-01", utm_term: "Instagram_Feed", src: null, sck: null, s1: null, s2: null, s3: null },
});
const hotmart = (evento = "PURCHASE_APPROVED", origin = { src: "ig", sck: "anuncio01", xcod: "camp01" }) => ({
  id: "evt-0000-0001", creation_date: 1765717200000, event: evento, version: "2.0.0",
  data: {
    product: { id: 1234567, ucode: "uc-0000", name: "Curso Exemplo" },
    buyer: { name: "Maria Teste", first_name: "Maria", last_name: "Teste", email: "maria@example.com", checkout_phone: "11999990000", document: "00000000000", document_type: "CPF", address: { country_iso: "BR", country: "Brasil" } },
    purchase: { transaction: "HP00000000000001", status: "APPROVED", order_date: 1765717100000, approved_date: 1765717200000, full_price: { value: 97.0, currency_value: "BRL" }, price: { value: 97.0, currency_value: "BRL" }, offer: { code: "abc123xy" }, payment: { type: "PIX", installments_number: 1 }, origin },
    commissions: [{ source: "MARKETPLACE", value: 9.67, currency_value: "BRL" }, { source: "PRODUCER", value: 87.33, currency_value: "BRL" }],
  },
});
const perfectpay = (status = 2) => ({
  token: "00000000000000000000000000000000", code: "PPCPMT0000TESTE", sale_amount: 97.0, currency_enum: 1, currency_enum_key: "BRL", installments: 1,
  payment_type_enum: 7, payment_type_enum_key: "pix", payment_method_enum_key: "pix", quantity: 1, sale_status_enum: status, sale_status_enum_key: "approved", sale_status_detail: "paid",
  date_created: "2026-12-14 10:20:00", date_approved: "2026-12-14 10:22:00",
  product: { code: "PPPBTESTE", name: "Curso Exemplo", external_reference: null, guarantee: 7 }, plan: { code: "PPLQTESTE", name: "Plano Único", offer_name: null, quantity: 1 },
  customer: { full_name: "Maria Teste", email: "maria@example.com", identification_type: "CPF", identification_number: "00000000000", phone_formated_ddi: "+5511999990000", country: "BR", ip: "203.0.113.10" },
  metadata: { utm_source: "facebook", utm_medium: "cpc", utm_campaign: "campanha-01", utm_content: "anuncio-01", utm_term: null, src: null, sck: null },
  webhook_owner: "PPA0TESTE",
  commission: [{ affiliation_type_enum: 1, affiliation_type_enum_key: "producer", name: "Produtor Teste", commission_amount: 87.3, currency_enum_key: "BRL" }, { affiliation_type_enum: 0, name: "PerfectPay", commission_amount: 9.7 }],
});
const tmb = (status = "Efetivado") => ({
  produtor: "Produtor Teste", lancamento: "Curso Exemplo", lancamento_id: 123, provedor_negociado: "TMB", pedido: 987654, status_pedido: status,
  cliente: "Maria Teste", documento: "00000000000", email: "maria@example.com", telefone_ativo: "+5511999990000",
  valor_principal: 1997.0, parcelas: 12, valor_entrada: 197.0, valor_parcela: 165.0, valor_total: 2177.0, taxa_administracao: 5.0,
  criado_em: "2026-12-14T10:20:00-03:00", data_efetivado: "2026-12-14T10:40:00", titulo: "Oferta Exemplo", code: "ABC123", endereco_pais: "BR", status_financeiro: "Adimplente",
  utm_source: "facebook", utm_medium: "cpc", utm_content: "anuncio-01", utm_campaign: "campanha-01",
  utm_last_source: "facebook", utm_last_medium: "cpc", utm_last_content: "anuncio-02", utm_last_campaign: "campanha-02",
});

const ticto = (status = "authorized") => ({
  version: "2.0", commission_type: "producer", status, status_date: "2026-12-14 10:22:00", token: "seg",
  payment_method: "pix", checkout_url: "https://checkout.ticto.com.br/ABC123XY",
  url_params: { query_params: { code: "ABC123XY" } },
  tracking: { utm_source: "FB", utm_medium: "conjunto-01", utm_campaign: "campanha-01", utm_content: "anuncio-01", utm_term: "Não Informado", src: "Não Informado", sck: "bc_visita01" },
  order: { id: 710, hash: "TOCE0E1122005PDB10HZ", transaction_hash: "TPC12CE162005BN72QGD", paid_amount: 9700, installments: 1, order_date: "2026-12-14 10:20:00" },
  item: { product_name: "Curso Exemplo", product_id: 268, offer_name: "Oferta 01", offer_id: 262, offer_code: "ABC123XY", quantity: 1, amount: 9700 },
  customer: { cpf: "00000000000", cnpj: null, name: "Maria Teste", email: "maria@example.com", phone: { ddi: "55", ddd: "11", number: "999990000" }, address: { city: "São Paulo", state: "SP", country: "Brasil" }, code: "UECA07378" },
  producer: { id: 1, name: "Produtor Teste", amount: 8730 }, affiliates: [], coproducers: [], marketplace_commission: 970,
});

// ---------- leitores ----------
test("Kiwify: pago em centavos, data de Brasília, taxa, comissão e UTMs do TrackingParameters", () => {
  const r = lerKiwify(kiwify());
  assert.equal(r.tipo, "pedido");
  const p = r.pedido;
  assert.equal(p.plataforma, "Kiwify"); assert.equal(p.pedidoId, "00000000-0000-4000-8000-000000000001");
  assert.equal(p.status, "pago"); assert.equal(p.metodo, "pix");
  assert.equal(p.totalCentavos, 9700); assert.equal(p.taxaCentavos, 1037); assert.equal(p.comissaoCentavos, 8663);
  assert.equal(p.criadoEm.toISOString(), "2026-12-14T13:20:00.000Z"); assert.equal(p.aprovadoEm.toISOString(), "2026-12-14T13:22:00.000Z");
  assert.equal(p.cliente.email, "maria@example.com"); assert.equal(p.cliente.pais, "BR");
  assert.deepEqual(p.rastreio, { utm_source: "FB", utm_medium: "conjunto-01", utm_campaign: "campanha-01", utm_content: "anuncio-01", utm_term: "Instagram_Feed" });
  assert.equal(p.produtos[0].nome, "Curso Exemplo");
});

test("Kiwify: reembolso, recusado, chargeback, Pix gerado e assinatura ignorada", () => {
  const com = (ev, st) => lerKiwify({ ...kiwify(), webhook_event_type: ev, order_status: st });
  const reemb = com("order_refunded", "refunded");
  assert.equal(reemb.pedido.status, "reembolsado"); assert.ok(reemb.pedido.reembolsadoEm instanceof Date);
  assert.equal(com("order_rejected", "refused").pedido.status, "recusado");
  assert.equal(com("chargeback", "chargedback").pedido.status, "chargeback");
  assert.equal(com("pix_created", "waiting_payment").pedido.status, "aguardando");
  assert.equal(com("subscription_renewed", "paid").tipo, "ignorar");
  assert.equal(lerKiwify({ webhook_event_type: "order_approved", order_id: "x" }).tipo, "invalido");
});

test("Hotmart: decimal vira centavos, comissões, src/sck e xcod da UTMify", () => {
  const r = lerHotmart(hotmart());
  assert.equal(r.tipo, "pedido");
  const p = r.pedido;
  assert.equal(p.pedidoId, "HP00000000000001"); assert.equal(p.status, "pago"); assert.equal(p.metodo, "pix");
  assert.equal(p.totalCentavos, 9700); assert.equal(p.taxaCentavos, 967); assert.equal(p.comissaoCentavos, 8733);
  assert.equal(p.criadoEm.getTime(), 1765717100000); assert.equal(p.cliente.pais, "BR");
  assert.deepEqual(p.rastreio, { src: "ig", sck: "anuncio01" }); // xcod sem separador não vira UTM
  const sep = "hQwK21wXxR";
  const x = `FB${sep}CAMPANHA A|111${sep}Conjunto A|333${sep}video_47|555${sep}Instagram_Reels`;
  assert.deepEqual(lerXcod(x), { utm_source: "FB", utm_medium: "Conjunto A|333", utm_campaign: "CAMPANHA A|111", utm_content: "video_47|555", utm_term: "Instagram_Reels" });
  const comX = lerHotmart(hotmart("PURCHASE_APPROVED", { xcod: x, sck: "bc_lead" })).pedido.rastreio;
  assert.equal(comX.utm_campaign, "CAMPANHA A|111"); assert.equal(comX.sck, "bc_lead");
});

test("Hotmart: reembolso usa a data do evento; cancelada = recusado; pedido de reembolso ignorado", () => {
  const r = lerHotmart(hotmart("PURCHASE_REFUNDED")).pedido;
  assert.equal(r.status, "reembolsado"); assert.equal(r.reembolsadoEm.getTime(), 1765717200000);
  assert.equal(lerHotmart(hotmart("PURCHASE_CANCELED")).pedido.status, "recusado");
  assert.equal(lerHotmart(hotmart("PURCHASE_CHARGEBACK")).pedido.status, "chargeback");
  assert.equal(lerHotmart(hotmart("PURCHASE_BILLET_PRINTED")).pedido.status, "aguardando");
  assert.equal(lerHotmart(hotmart("PURCHASE_PROTEST")).tipo, "ignorar");
  assert.equal(lerHotmart(hotmart("PURCHASE_OUT_OF_SHOPPING_CART")).tipo, "ignorar");
});

test("PerfectPay: status numérico (até em texto), metadata e comissões", () => {
  const p = lerPerfectpay(perfectpay()).pedido;
  assert.equal(p.plataforma, "PerfectPay"); assert.equal(p.pedidoId, "PPCPMT0000TESTE"); assert.equal(p.status, "pago");
  assert.equal(p.totalCentavos, 9700); assert.equal(p.taxaCentavos, 970); assert.equal(p.comissaoCentavos, 8730); assert.equal(p.metodo, "pix");
  assert.equal(p.criadoEm.toISOString(), "2026-12-14T13:20:00.000Z");
  assert.deepEqual(p.rastreio, { utm_source: "facebook", utm_medium: "cpc", utm_campaign: "campanha-01", utm_content: "anuncio-01" });
  assert.equal(lerPerfectpay(perfectpay("7")).pedido.status, "reembolsado");
  assert.equal(lerPerfectpay(perfectpay(5)).pedido.status, "recusado");
  assert.equal(lerPerfectpay(perfectpay(9)).pedido.status, "chargeback");
  assert.equal(lerPerfectpay(perfectpay(1)).pedido.status, "aguardando");
  assert.equal(lerPerfectpay(perfectpay(12)).tipo, "ignorar");
});

test("TMB: Efetivado = pago (valor_total), Cancelado = reembolsado, último toque nas UTMs, etapas ignoradas", () => {
  const p = lerTmb(tmb()).pedido;
  assert.equal(p.plataforma, "TMB"); assert.equal(p.pedidoId, "987654"); assert.equal(p.status, "pago"); assert.equal(p.metodo, "boleto");
  assert.equal(p.totalCentavos, 217700); assert.equal(p.taxaCentavos, null);
  assert.equal(p.criadoEm.toISOString(), "2026-12-14T13:20:00.000Z"); assert.equal(p.aprovadoEm.toISOString(), "2026-12-14T13:40:00.000Z");
  assert.deepEqual(p.rastreio, { utm_source: "facebook", utm_medium: "cpc", utm_campaign: "campanha-02", utm_content: "anuncio-02" });
  assert.equal(lerTmb(tmb("Cancelado")).pedido.status, "reembolsado");
  assert.equal(lerTmb(tmb("Pendente")).tipo, "ignorar");
  assert.equal(lerTmb({ ...tmb(), fase_checkout: "Aguardando Pagamento" }).tipo, "ignorar");
});

test("Ticto: pago em centavos, token no corpo, UTMs sem 'Não Informado', taxa e comissão", () => {
  const r = lerTicto(ticto());
  assert.equal(r.tipo, "pedido");
  const p = r.pedido;
  assert.equal(p.plataforma, "Ticto"); assert.equal(p.pedidoId, "TOCE0E1122005PDB10HZ");
  assert.equal(p.status, "pago"); assert.equal(p.metodo, "pix");
  assert.equal(p.totalCentavos, 9700); assert.equal(p.taxaCentavos, 970); assert.equal(p.comissaoCentavos, 8730);
  assert.equal(p.criadoEm.toISOString(), "2026-12-14T13:20:00.000Z"); assert.equal(p.aprovadoEm.toISOString(), "2026-12-14T13:22:00.000Z");
  assert.equal(p.cliente.email, "maria@example.com"); assert.equal(p.cliente.telefone, "5511999990000"); assert.equal(p.cliente.pais, "BR");
  assert.deepEqual(p.rastreio, { utm_source: "FB", utm_medium: "conjunto-01", utm_campaign: "campanha-01", utm_content: "anuncio-01", sck: "bc_visita01" });
  assert.equal(p.produtos[0].nome, "Curso Exemplo"); assert.equal(p.produtos[0].planoId, "ABC123XY");
  assert.equal(lerTicto(ticto("pix_created")).pedido.status, "aguardando");
  assert.equal(lerTicto(ticto("bank_slip_created")).pedido.status, "aguardando");
  assert.equal(lerTicto(ticto("refused")).pedido.status, "recusado");
  assert.equal(lerTicto(ticto("refunded")).pedido.status, "reembolsado");
  assert.equal(lerTicto(ticto("chargeback")).pedido.status, "chargeback");
  assert.equal(lerTicto(ticto("abandoned_cart")).tipo, "ignorar");
  assert.equal(lerTicto(ticto("subscription_canceled")).tipo, "ignorar");
  assert.equal(lerTicto({ status: "authorized", order: {} }).tipo, "invalido");
});

test("Kiwify: HMAC-SHA1 confere com o vetor oficial", async () => {
  const corpo = '{"order_id":"9b1c2d3e-0000-4000-8000-000000000001","order_status":"paid","webhook_event_type":"order_approved"}';
  assert.equal(await hmacSha1Hex("kiwify-token-de-teste", corpo), "bf18f352a4f981b91dfa3f6d8742a81080ab8c86");
});

// ---------- receptor ----------
// 16/12: webhook sem chave é recusado. criar() cadastra com a chave "seg" e postar() assina pela plataforma.
const plataformaDe = new Map();
const criar = async (env, dados) => { const w = await banco(env, "webhook-criar", { tokenPlataforma: "seg", ...dados }); plataformaDe.set(w.id, dados.plataforma); return w; };
const postar = async (env, id, corpo, { headers = {}, query = "" } = {}) => {
  const plat = plataformaDe.get(id), assinar = plat && !query && !Object.keys(headers).length;
  if (assinar && (plat === "perfectpay" || plat === "ticto") && typeof corpo === "object") corpo = { ...corpo, token: "seg" };
  const body = typeof corpo === "string" ? corpo : JSON.stringify(corpo);
  if (assinar && plat === "kiwify") query = "?signature=" + (await hmacSha1Hex("seg", body));
  if (assinar && plat === "hotmart") headers = { "x-hotmart-hottok": "seg" };
  if (assinar && plat === "tmb") headers = { "x-webhook-secret": "seg" };
  const url = new URL(`https://batfy.test/wh/${id}${query}`);
  return receberWebhook(new Request(url, { method: "POST", body, headers: { "content-type": "application/json", ...headers } }), env, url, util);
};

test("receptor: grava a venda sem mandar Purchase à Meta, conta o recebido e anota o evento", async () => {
  capiChamada = 0;
  const env = envFalso({ RASTREIO_ENVIAR_COMPRA: "1", META_TOKEN: "x" });
  const w = await criar(env, { nome: "Kiwify principal", plataforma: "kiwify" });
  assert.match(w.id, /^[a-f0-9]{32}$/);
  const r = await postar(env, w.id, kiwify());
  assert.equal(r.status, 200);
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.plataforma, "Kiwify"); assert.equal(p.total_cents, 9700); assert.equal(p.capi_status, "desligado");
  assert.equal(p.atribuicao.utm_campaign, "campanha-01"); assert.match(p.entrada, /^webhook:kiwify:/);
  assert.equal(capiChamada, 0);
  const [lw] = await banco(env, "webhooks");
  assert.equal(lw.recebidos, 1); assert.ok(lw.ultimo_em); assert.equal(lw.token_plataforma, undefined);
  const ev = (await banco(env, "eventos", {})).linhas[0];
  assert.equal(ev.origem, "kiwify"); assert.equal(ev.resultado, "gravado"); assert.equal(ev.status_lido, "pago");
});

test("receptor: segredo errado ou webhook desativado → 404 sem detalhe", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: "H", plataforma: "hotmart" });
  assert.equal((await postar(env, "f".repeat(32), hotmart())).status, 404);
  assert.equal((await postar(env, "curto", hotmart())).status, 404);
  await banco(env, "webhook-ativo", { id: w.id, ativo: false });
  const r = await postar(env, w.id, hotmart());
  assert.equal(r.status, 404); assert.equal(await r.text(), "Não encontrado");
  assert.equal((await banco(env, "pedidos", {})).length, 0);
  // pelo worker.js também
  const viaWorker = await worker.fetch(new Request(`https://batfy.test/wh/${"a".repeat(32)}`, { method: "POST", body: "{}" }), env, {});
  assert.equal(viaWorker.status, 404);
});

test("receptor: o mesmo pedido reenviado não duplica; mudança de status atualiza", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: "PP", plataforma: "perfectpay" });
  assert.equal((await postar(env, w.id, perfectpay())).status, 200);
  assert.equal((await postar(env, w.id, perfectpay())).status, 200);
  assert.equal((await banco(env, "pedidos", {})).length, 1);
  await postar(env, w.id, perfectpay(7));
  const ps = await banco(env, "pedidos", {});
  assert.equal(ps.length, 1); assert.equal(ps[0].status, "reembolsado");
  const res = (await banco(env, "eventos", {})).linhas.map((e) => e.resultado).reverse();
  assert.deepEqual(res, ["gravado", "duplicado", "atualizado"]);
});

test("receptor: token da plataforma errado → 401; certo passa", async () => {
  const env = envFalso();
  const k = await banco(env, "webhook-criar", { nome: "K", plataforma: "kiwify", tokenPlataforma: "kiwify-token-de-teste" });
  const cru = JSON.stringify(kiwify());
  assert.equal((await postar(env, k.id, cru, { query: "?signature=" + "0".repeat(40) })).status, 401);
  assert.equal((await postar(env, k.id, cru)).status, 401);
  assert.equal((await postar(env, k.id, cru, { query: "?signature=" + (await hmacSha1Hex("kiwify-token-de-teste", cru)) })).status, 200);
  const h = await banco(env, "webhook-criar", { nome: "H", plataforma: "hotmart", tokenPlataforma: "hottok-certo" });
  assert.equal((await postar(env, h.id, hotmart(), { headers: { "x-hotmart-hottok": "errado" } })).status, 401);
  assert.equal((await postar(env, h.id, hotmart(), { headers: { "x-hotmart-hottok": "hottok-certo" } })).status, 200);
  const pp = await banco(env, "webhook-criar", { nome: "P", plataforma: "perfectpay", tokenPlataforma: "11111111111111111111111111111111" });
  assert.equal((await postar(env, pp.id, perfectpay())).status, 401);
  const t = await banco(env, "webhook-criar", { nome: "T", plataforma: "tmb", tokenPlataforma: "segredo-tmb" });
  assert.equal((await postar(env, t.id, tmb())).status, 401);
  assert.equal((await postar(env, t.id, tmb(), { headers: { "x-webhook-secret": "segredo-tmb" } })).status, 200);
  assert.equal((await banco(env, "pedidos", {})).length, 3);
  assert.ok((await banco(env, "eventos", {})).linhas.some((e) => e.resultado === "recusado"));
});

test("receptor: JSON inválido → 400, corpo grande → 413, evento que não é venda → 200 ignorado", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: "T", plataforma: "tmb" });
  assert.equal((await postar(env, w.id, "{nao é json")).status, 400);
  assert.equal((await postar(env, w.id, JSON.stringify({ x: "a".repeat(LIMITE_CORPO) }))).status, 413);
  const r = await postar(env, w.id, [{ dados: { pedido_id: 1 } }]);
  assert.equal(r.status, 200); assert.equal((await r.json()).ignorado, true);
  assert.equal((await banco(env, "pedidos", {})).length, 0);
});

// ---------- tela ----------
test("aba Webhooks: cartões escapam o nome, URL /wh/<id>, painel de plataformas e Credenciais de API", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: `<script>alert("x")</script>`, plataforma: "hotmart" });
  await banco(env, "entrada-criar", { nome: "TMB <i>", provedor: "tmb" });
  const d = await dadosIntegracoes(env);
  const html = htmlIntegracoes(d, { aba: "webhooks", base: "/painel/t", host: "batfy.test", esc, env, novo: null });
  assert.ok(!html.includes(`<script>alert("x")</script>`));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  assert.ok(html.includes(`https://batfy.test/wh/${w.id}`));
  assert.match(html, /Adicione webhooks para se conectar com as plataformas de venda:/);
  assert.match(html, /Status: <i class="ig-on">Ativado<\/i>/);
  assert.match(html, /Adicionar Webhook/); assert.match(html, /Adicionar Credencial/); assert.match(html, /Credenciais de API/);
  assert.match(html, /data-plat="kiwify"/); assert.match(html, /data-plat="cakto"/); assert.match(html, /disabled[^>]*>Kirvano/);
  assert.ok(html.includes("TMB &lt;i&gt;"));
  const utms = htmlIntegracoes(d, { aba: "utms", base: "/painel/t", host: "batfy.test", esc, env, novo: null });
  assert.ok(utms.includes(esc(UTM_META)) && utms.includes("/r/v1.js"));
  for (const aba of ["anuncios", "pixel", "whatsapp", "testes"]) assert.match(htmlIntegracoes(d, { aba, base: "/p", host: "x", esc, env, novo: null }), /Integrações/);
});

test("ações da aba: criar (JSON com a URL), renomear, desativar, apagar e origem de fora → 403", async () => {
  const env = envFalso();
  const url = new URL("https://batfy.test/painel/t/webhooks");
  const form = (campos) => { const f = new FormData(); for (const [k, v] of Object.entries(campos)) f.set(k, v); return f; };
  const req = (campos, headers = {}) => new Request(url, { method: "POST", body: form(campos), headers });
  const semChave = await acaoWebhooks(req({ acao: "criar", plataforma: "kiwify", nome: "Minha Kiwify", token: "" }, { accept: "application/json", origin: "https://batfy.test" }), env, url, "/painel/t");
  assert.equal(semChave.status, 400); assert.equal((await semChave.json()).erro, "falta a chave da plataforma");
  const r = await acaoWebhooks(req({ acao: "criar", plataforma: "kiwify", nome: "Minha Kiwify", token: "tk" }, { accept: "application/json", origin: "https://batfy.test" }), env, url, "/painel/t");
  const j = await r.json();
  assert.equal(j.ok, true); assert.match(j.url, /^https:\/\/batfy\.test\/wh\/[a-f0-9]{32}$/);
  assert.equal((await acaoWebhooks(req({ acao: "criar", plataforma: "kirvano", nome: "x" }, { accept: "application/json" }), env, url, "/painel/t")).status, 400);
  const red = await acaoWebhooks(req({ acao: "renomear", id: j.id, nome: "Kiwify 2" }), env, url, "/painel/t");
  assert.equal(red.status, 303); assert.equal(red.headers.get("location"), "/painel/t/entradas?aba=webhooks");
  await acaoWebhooks(req({ acao: "desativar", id: j.id }), env, url, "/painel/t");
  let [w] = await banco(env, "webhooks");
  assert.equal(w.nome, "Kiwify 2"); assert.equal(w.ativo, 0);
  assert.equal((await acaoWebhooks(req({ acao: "apagar", id: j.id }, { origin: "https://outro.site" }), env, url, "/painel/t")).status, 403);
  await acaoWebhooks(req({ acao: "apagar", id: j.id }), env, url, "/painel/t");
  assert.equal((await banco(env, "webhooks")).length, 0);
  const semJs = await acaoWebhooks(req({ acao: "criar", plataforma: "tmb", nome: "TMB", token: "tk" }), env, url, "/painel/t");
  assert.equal(semJs.criado.plataforma, "tmb");
});

test("chave por checkout: ligada manda a Compra à Meta com as UTMs; desligada não manda", async () => {
  const env = envFalso({ META_TOKEN: "x" });
  const w = await criar(env, { nome: "Kiwify principal", plataforma: "kiwify" });
  // liga pelo menu ⋮ (mesma ação do formulário da tela)
  const f = new FormData(); f.set("acao", "compra-ligar"); f.set("id", w.id);
  const resp = await acaoWebhooks(new Request("https://batfy.test/painel/t/webhooks", { method: "POST", body: f, headers: { accept: "application/json" } }), env, new URL("https://batfy.test/painel/t/webhooks"), "/painel/t");
  assert.equal(resp.status, 200);
  assert.equal((await banco(env, "webhooks"))[0].enviar_compra, 1);
  const enviados = [];
  const utilCap = { lerVisita: async () => null, capi: async (_e, ev) => { enviados.push(ev); return true; } };
  const corpoK = JSON.stringify(kiwify());
  const url = new URL(`https://batfy.test/wh/${w.id}?signature=${await hmacSha1Hex("seg", corpoK)}`);
  await receberWebhook(new Request(url, { method: "POST", body: corpoK, headers: { "content-type": "application/json" } }), env, url, utilCap);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].event_name, "Purchase");
  assert.equal(enviados[0].custom_data.utm_campaign, "campanha-01");
  assert.equal((await banco(env, "pedidos", {}))[0].capi_status, "enviado");
  // desliga: a próxima venda só grava
  await banco(env, "webhook-compra", { id: w.id, ligado: false });
  const outro = { ...kiwify(), order_id: "00000000-0000-4000-8000-000000000002" };
  await receberWebhook(new Request(url, { method: "POST", body: JSON.stringify(outro), headers: { "content-type": "application/json" } }), env, url, utilCap);
  assert.equal(enviados.length, 1);
});

test("credencial de API: chave por credencial liga a Compra à Meta", async () => {
  const env = envFalso({ META_TOKEN: "x" });
  const { id } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  assert.equal((await banco(env, "entradas"))[0].enviar_compra, 0);
  await banco(env, "entrada-compra", { id, ligado: true });
  assert.equal((await banco(env, "entradas"))[0].enviar_compra, 1);
});

test("aba Webhooks mostra a chave da Compra e o aviso do pixel", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: "Hotmart", plataforma: "hotmart" });
  await banco(env, "webhook-compra", { id: w.id, ligado: true });
  const d = await dadosIntegracoes(env);
  const h = htmlIntegracoes(d, { aba: "webhooks", base: "/painel/t", host: "batfy.test", esc, env });
  assert.match(h, /enviando com as UTMs/);
  assert.match(h, /Parar de mandar a Compra à Meta/);
  const px = htmlIntegracoes(d, { aba: "pixel", base: "/painel/t", host: "batfy.test", esc, env });
  assert.match(px, /1 enviando/);
});

test("credencial com a chave desligada não manda a Compra, mesmo com RASTREIO_ENVIAR_COMPRA=1", async () => {
  const { gravar } = await import("../src/rastreio/rotas.js");
  const env = envFalso({ RASTREIO_ENVIAR_COMPRA: "1", META_TOKEN: "x" });
  let n = 0;
  const u = { lerVisita: async () => null, capi: async () => { n += 1; return true; } };
  const { lerKiwify } = await import("../src/rastreio/webhooks.js");
  const pedido = lerKiwify(kiwify()).pedido;
  await gravar(env, pedido, "api:tmb:x", u, { enviarCompra: false });
  assert.equal(n, 0);
});

test("Cakto como webhook normal: chave secreta confere, venda entra e a Compra só vai com a chave ligada", async () => {
  const env = envFalso({ META_TOKEN: "x" });
  const w = await banco(env, "webhook-criar", { nome: "Cakto", plataforma: "cakto", tokenPlataforma: "segredo-cakto" });
  const enviados = [];
  const u = { lerVisita: async () => null, capi: async (_e, ev) => { enviados.push(ev); return true; } };
  const url = new URL(`https://batfy.test/wh/${w.id}`);
  const venda = (secret, id) => ({ secret, event: "purchase_approved", data: { id, amount: 47, customer: { name: "Ana", email: "a@b.com" }, product: { id: "p", name: "Curso" },
    utm_source: "FB", utm_campaign: "C1|123", utm_medium: "A1|456", utm_content: "AD1|789", createdAt: "2026-12-16T20:00:00Z" } });
  const mandar = (c) => receberWebhook(new Request(url, { method: "POST", body: JSON.stringify(c), headers: { "content-type": "application/json" } }), env, url, u);
  assert.equal((await mandar(venda("errado", "c1"))).status, 401);
  assert.equal((await mandar(venda("segredo-cakto", "c1"))).status, 200);
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.plataforma, "Cakto"); assert.equal(p.status, "pago"); assert.equal(p.capi_status, "desligado");
  assert.equal(enviados.length, 0);
  await banco(env, "webhook-compra", { id: w.id, ligado: true });
  await mandar(venda("segredo-cakto", "c2"));
  assert.equal(enviados.length, 1); assert.equal(enviados[0].custom_data.utm_campaign, "C1|123");
});

test("Ticto como webhook normal: token do corpo confere e a venda entra", async () => {
  const env = envFalso();
  const w = await criar(env, { nome: "Ticto principal", plataforma: "ticto" });
  assert.equal((await postar(env, w.id, { ...ticto(), token: "errado" }, { headers: { "x-teste": "1" } })).status, 401);
  assert.equal((await postar(env, w.id, ticto())).status, 200);
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.plataforma, "Ticto"); assert.equal(p.status, "pago"); assert.equal(p.total_cents, 9700);
});

test("segurança: webhook sem chave recusa tudo; Cakto assinada exige assinatura certa e recente", async () => {
  const { hmacHex } = await import("../src/util.js");
  const env = envFalso();
  const semChave = await banco(env, "webhook-criar", { nome: "Velho", plataforma: "hotmart" });
  assert.equal((await postar(env, semChave.id, hotmart())).status, 401);
  const c = await banco(env, "webhook-criar", { nome: "Cakto", plataforma: "cakto", tokenPlataforma: "seg" });
  const corpo = JSON.stringify({ secret: "seg", event: "purchase_approved", data: { id: "x1", amount: 10, customer: { email: "a@b.com" }, product: { id: "p", name: "P" } } });
  const agora = String(Math.floor(Date.now() / 1000)), velho = String(Math.floor(Date.now() / 1000) - 3600);
  const assinado = async (ts) => ({ "x-cakto-timestamp": ts, "x-cakto-signature": `v1=${await hmacHex("seg", `${ts}.${corpo}`)}` });
  assert.equal((await postar(env, c.id, corpo, { headers: await assinado(velho) })).status, 401, "reenvio antigo");
  assert.equal((await postar(env, c.id, corpo, { headers: { "x-cakto-timestamp": agora, "x-cakto-signature": "v1=00" } })).status, 401, "assinatura errada não cai no secret");
  assert.equal((await postar(env, c.id, corpo, { headers: await assinado(agora) })).status, 200);
  assert.equal((await postar(env, c.id, corpo)).status, 200, "sem assinatura, vale o secret do corpo (formato antigo da Cakto)");
});
