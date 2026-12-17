// Testes do rastreio de vendas (substituto da UTMify). Rodar: node --test testes/rastreio-vendas.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { normalizarRastreio, telefoneParaHash } from "../src/rastreio/pedido.js";
import { lerPedidoUtmify } from "../src/rastreio/utmify.js";
import { atribuicaoDaVenda, chavesDeBusca, escolherVisitante } from "../src/rastreio/casamento.js";
import { eventIdDaCompra, montarCompra } from "../src/rastreio/compra.js";
import { lerWebhookCakto } from "../src/rastreio/cakto.js";

const sha = (s) => createHash("sha256").update(s).digest("hex");

// ---------- formato da UTMify ----------
function exemploDaDoc() {
  return {
    orderId: "PED-123", platform: "GlobalPay", paymentMethod: "pix", status: "paid",
    createdAt: "2024-07-26 14:35:13", approvedDate: "2024-07-26 14:43:37", refundedAt: null,
    customer: { name: "Maria Teste", email: "Maria@Exemplo.com ", phone: "11999998888", document: "12345678909", country: "BR", ip: "200.100.50.25" },
    products: [{ id: "prod-1", name: "Curso", planId: null, planName: null, quantity: 1, priceInCents: 10000 }],
    trackingParameters: { src: null, sck: "bc_abcdefghijklmnopqrstuv", utm_source: "FB", utm_campaign: "Campanha A|1", utm_medium: "Conjunto 1|2", utm_content: "Anuncio 1|3", utm_term: "Instagram_Reels" },
    commission: { totalPriceInCents: 10000, gatewayFeeInCents: 400, userCommissionInCents: 9600 },
    isTest: false,
  };
}

test("UTMify: aceita o exemplo da documentação e normaliza", () => {
  const r = lerPedidoUtmify(exemploDaDoc());
  assert.equal(r.ok, true);
  const p = r.pedido;
  assert.equal(p.status, "pago");
  assert.equal(p.metodo, "pix");
  assert.equal(p.criadoEm.toISOString(), "2024-07-26T14:35:13.000Z");
  assert.equal(p.aprovadoEm.toISOString(), "2024-07-26T14:43:37.000Z");
  assert.equal(p.moeda, "BRL");
  assert.deepEqual([p.totalCentavos, p.taxaCentavos, p.comissaoCentavos], [10000, 400, 9600]);
  assert.equal(p.cliente.email, "maria@exemplo.com");
  assert.deepEqual(p.rastreio, { sck: "bc_abcdefghijklmnopqrstuv", utm_source: "FB", utm_campaign: "Campanha A|1", utm_medium: "Conjunto 1|2", utm_content: "Anuncio 1|3", utm_term: "Instagram_Reels" });
});

test("UTMify: traduz todos os status e métodos", () => {
  const status = { waiting_payment: "aguardando", paid: "pago", refused: "recusado", refunded: "reembolsado", chargedback: "chargeback" };
  for (const [deles, nosso] of Object.entries(status)) assert.equal(lerPedidoUtmify({ ...exemploDaDoc(), status: deles }).pedido.status, nosso);
  const metodos = { credit_card: "cartao", boleto: "boleto", pix: "pix", paypal: "paypal", free_price: "gratuito" };
  for (const [deles, nosso] of Object.entries(metodos)) assert.equal(lerPedidoUtmify({ ...exemploDaDoc(), paymentMethod: deles }).pedido.metodo, nosso);
});

test("UTMify: moeda informada e isTest ausente", () => {
  const c = exemploDaDoc();
  delete c.isTest;
  c.commission = { totalPriceInCents: 5000, gatewayFeeInCents: 0, userCommissionInCents: 5000, currency: "USD" };
  const r = lerPedidoUtmify(c);
  assert.equal(r.pedido.moeda, "USD");
  assert.equal(r.pedido.teste, false);
});

test("UTMify: recusa com a lista de campos inválidos", () => {
  const c = exemploDaDoc();
  c.status = "aprovado"; c.createdAt = "26/07/2024"; c.products = [];
  const r = lerPedidoUtmify(c);
  assert.equal(r.ok, false);
  assert.deepEqual(r.erros.map((e) => e.campo).sort(), ["createdAt", "products", "status"]);
});

test("UTMify: recusa centavos fracionados e corpo que não é objeto", () => {
  const c = exemploDaDoc();
  c.commission = { totalPriceInCents: 99.9, gatewayFeeInCents: 0, userCommissionInCents: 99.9 };
  assert.equal(lerPedidoUtmify(c).ok, false);
  assert.equal(lerPedidoUtmify(null).ok, false);
  assert.equal(lerPedidoUtmify("x").ok, false);
});

test("rastreio: lista fechada, sem vazio, sem macro, sem texto gigante", () => {
  assert.deepEqual(normalizarRastreio({ utm_source: " FB ", src: "x", xpto: "fora", utm_term: 5 }), { utm_source: "FB", src: "x" });
  assert.deepEqual(normalizarRastreio({ utm_medium: "{{adset.name}}", utm_content: "{ad_id}", utm_campaign: "a".repeat(201), utm_term: "ok" }), { utm_term: "ok" });
  assert.deepEqual(normalizarRastreio(null), {});
});

test("telefone: 55 em número BR, recusa lixo", () => {
  assert.equal(telefoneParaHash("11 99999-8888"), "5511999998888");
  assert.equal(telefoneParaHash("+55 11 99999-8888"), "5511999998888");
  assert.equal(telefoneParaHash("123"), null);
});

// ---------- casamento ----------
function pedido(extra = {}) {
  return {
    plataforma: "Cakto", pedidoId: "ORD-9", status: "pago", metodo: "pix",
    criadoEm: new Date("2026-12-14T12:00:00Z"), aprovadoEm: new Date("2026-12-14T12:05:00Z"), reembolsadoEm: null,
    moeda: "BRL", totalCentavos: 5903, taxaCentavos: 300, comissaoCentavos: 5603,
    cliente: { nome: "Ana Maria Souza", email: "ana@x.com", telefone: "11999998888", documento: null, pais: "BR", ip: "200.1.1.1" },
    produtos: [
      { id: "principal", nome: "Curso Principal", planoId: null, planoNome: null, quantidade: 1, precoCentavos: 4700 },
      { id: "kit", nome: "Kit Vendedor", planoId: null, planoNome: null, quantidade: 1, precoCentavos: 1203 },
    ],
    rastreio: {}, teste: false, ...extra,
  };
}
const vis = (id, extra = {}) => ({ id, leadId: `lead${id}`, atualizadoEm: new Date("2026-12-14T11:00:00Z"), ultimoToque: null, primeiroToque: null, ...extra });

test("casamento: lead id do sck bc_, hashes iguais aos do navegador", async () => {
  const k = await chavesDeBusca(pedido({ rastreio: { sck: "bc_AbCdEfGhIjKlMnOpQrStUv" } }));
  assert.equal(k.leadId, "AbCdEfGhIjKlMnOpQrStUv");
  assert.equal(k.emailSha256, sha("ana@x.com"));
  assert.equal(k.telefoneSha256, sha("5511999998888"));
  assert.equal((await chavesDeBusca(pedido({ rastreio: { sck: "hotmart_1" } }))).leadId, null);
});

test("casamento: lead vence e-mail; e-mail mais recente; depois telefone; nada = null", () => {
  assert.equal(escolherVisitante({ porLead: vis("L"), porEmail: [vis("E")], porTelefone: [] }).como, "lead");
  const r = escolherVisitante({ porLead: null, porEmail: [vis("velho", { atualizadoEm: new Date(1) }), vis("novo", { atualizadoEm: new Date(2e12) })], porTelefone: [] });
  assert.equal(r.visitante.id, "novo");
  assert.equal(escolherVisitante({ porLead: null, porEmail: [], porTelefone: [vis("T")] }).como, "telefone");
  assert.equal(escolherVisitante({ porLead: null, porEmail: [], porTelefone: [] }), null);
});

test("atribuição: toque da visita vence o do checkout; sck fica", () => {
  const v = vis("L", { ultimoToque: { utm_source: "fb", utm_campaign: "C1", utm_adset: "A1", utm_ad: "AD1", fbclid: "x", landing_url: "u" } });
  assert.deepEqual(atribuicaoDaVenda(pedido({ rastreio: { utm_source: "FB", utm_campaign: "outra", sck: "bc_x" } }), v),
    { utm_source: "fb", utm_campaign: "C1", utm_adset: "A1", utm_ad: "AD1", fbclid: "x", sck: "bc_x" });
  assert.deepEqual(atribuicaoDaVenda(pedido({ rastreio: { utm_source: "FB" } }), null), { utm_source: "FB" });
});

// ---------- Purchase ----------
const visita = { leadId: "AbCdEfGhIjKlMnOpQrStUv", fbp: "fb.1.1.123", fbc: "fb.1.2.abc", ip: "2804::1", userAgent: "Mozilla/5.0", urlDeEntrada: "https://loja.exemplo/?utm_source=fb" };

test("Purchase: visita + UTMs + valor total", async () => {
  const e = await montarCompra({ pedido: pedido(), visitante: visita, utms: { utm_source: "fb", utm_campaign: "C1", utm_adset: "A1", utm_ad: "AD1", fbclid: "zz", sck: "bc_x" }, valor: "total" });
  assert.equal(e.event_id, "compra:cakto:ORD-9");
  assert.equal(e.action_source, "website");
  assert.equal(e.event_source_url, visita.urlDeEntrada);
  assert.deepEqual(e.user_data, {
    em: [sha("ana@x.com")], ph: [sha("5511999998888")], fn: [sha("ana")], ln: [sha("souza")], country: [sha("br")],
    external_id: [sha("AbCdEfGhIjKlMnOpQrStUv")], fbp: "fb.1.1.123", fbc: "fb.1.2.abc", client_ip_address: "2804::1", client_user_agent: "Mozilla/5.0",
  });
  assert.equal(e.custom_data.value, 59.03);
  assert.deepEqual(e.custom_data.content_ids, ["principal", "kit"]);
  assert.equal(e.custom_data.utm_ad, "AD1");
  assert.equal(e.custom_data.fbclid, undefined); // click id não é dimensão de anúncio
});

test("Purchase: comissão; sem visita vira system_generated; só pago", async () => {
  assert.equal((await montarCompra({ pedido: pedido(), visitante: visita, valor: "comissao" })).custom_data.value, 56.03);
  const sem = await montarCompra({ pedido: pedido(), visitante: null });
  assert.equal(sem.action_source, "system_generated");
  assert.equal(sem.user_data.client_ip_address, "200.1.1.1");
  assert.equal(sem.user_data.external_id, undefined);
  for (const status of ["aguardando", "recusado", "reembolsado", "chargeback"]) assert.equal(await montarCompra({ pedido: pedido({ status }), visitante: visita }), null);
  assert.equal(eventIdDaCompra(pedido({ plataforma: "TMB" })), "compra:tmb:ORD-9");
});

// ---------- Cakto ----------
const AGORA = new Date("2026-12-14T15:00:00Z");
function cakto(event, extra = {}) {
  return { secret: "s", event, data: {
    id: "cakto-ord-1", amount: 59.03, customer: { name: "Ana Souza", email: " Ana@X.com", phone: "11999998888" },
    product: { id: "prod-principal", name: "Curso Principal" }, sck: "bc_AbCdEfGhIjKlMnOpQrStUv",
    utm_source: "fb", utm_campaign: "C1|123", utm_medium: "A1|456", utm_content: "AD1|789", utm_term: "{{placement}}",
    createdAt: "2026-12-14T14:58:00Z", ...extra } };
}

test("Cakto: compra aprovada vira pedido pago com UTMs e sck", () => {
  const r = lerWebhookCakto(cakto("purchase_approved"), AGORA);
  assert.equal(r.tipo, "pedido");
  const p = r.pedido;
  assert.equal(p.status, "pago");
  assert.equal(p.totalCentavos, 5903);
  assert.equal(p.criadoEm.toISOString(), "2026-12-14T14:58:00.000Z");
  assert.equal(p.aprovadoEm.toISOString(), AGORA.toISOString());
  assert.equal(p.cliente.email, "ana@x.com");
  assert.deepEqual(p.rastreio, { sck: "bc_AbCdEfGhIjKlMnOpQrStUv", utm_source: "fb", utm_campaign: "C1|123", utm_medium: "A1|456", utm_content: "AD1|789" });
});

test("Cakto: eventos de pedido, método pelo evento, reembolso com data", () => {
  const casos = { purchase_refused: "recusado", refund: "reembolsado", chargeback: "chargeback", pix_gerado: "aguardando", boleto_gerado: "aguardando" };
  for (const [ev, st] of Object.entries(casos)) assert.equal(lerWebhookCakto(cakto(ev), AGORA).pedido.status, st);
  assert.equal(lerWebhookCakto(cakto("pix_gerado"), AGORA).pedido.metodo, "pix");
  assert.equal(lerWebhookCakto(cakto("refund"), AGORA).pedido.reembolsadoEm.toISOString(), AGORA.toISOString());
});

test("Cakto: refund_requested, abandono e assinatura não são pedido; sem id/valor é inválido", () => {
  for (const ev of ["refund_requested", "checkout_abandonment", "pix_expirado", "subscription_created"]) assert.equal(lerWebhookCakto(cakto(ev), AGORA).tipo, "ignorar");
  assert.equal(lerWebhookCakto(cakto("purchase_approved", { id: "" }), AGORA).tipo, "invalido");
  assert.equal(lerWebhookCakto(cakto("purchase_approved", { amount: null }), AGORA).tipo, "invalido");
});

test("Cakto: V2 em lista, cliente em campos planos, callback antigo vira o elo", () => {
  const c = cakto("purchase_approved", { customer: undefined, customerName: "Bia", customerEmail: "bia@x.com", customerCellphone: "21988887777", sck: undefined, callback: "vid-antigo-123" });
  const r = lerWebhookCakto({ ...c, data: [c.data] }, AGORA);
  assert.deepEqual([r.pedido.cliente.nome, r.pedido.cliente.email, r.pedido.cliente.telefone], ["Bia", "bia@x.com", "21988887777"]);
  assert.equal(r.pedido.rastreio.sck, "vid-antigo-123");
});
