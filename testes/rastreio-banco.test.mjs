// Banco e rotas do rastreio com SQLite real (node:sqlite) no lugar do Durable Object.
// Rodar com Node 24: PATH=/opt/homebrew/bin:$PATH node --test testes/rastreio-banco.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { RastreioDB } from "../src/rastreio/objeto.js";
import { apiUtmify, registrarDaCakto } from "../src/rastreio/rotas.js";
import { banco } from "../src/rastreio/objeto.js";

// Durable Object falso: mesma interface de state.storage.sql que a Cloudflare.
function envFalso(extra = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) };
  const objeto = new RastreioDB({ storage: { sql } });
  return {
    RASTREIO: { idFromName: () => "principal", get: () => ({ fetch: (url, init) => objeto.fetch(new Request(url, init)) }) },
    ...extra,
  };
}

const VID = "0123456789abcdef0123456789abcdef";
function utilFalso(visitas = {}) {
  const enviados = [];
  return {
    enviados,
    lerVisita: async (_env, vid) => visitas[vid] || null,
    capi: async (_env, evento) => { enviados.push(evento); return true; },
  };
}

function pedidoUtmify(extra = {}) {
  return {
    orderId: "TMB-1", platform: "TMB", paymentMethod: "pix", status: "paid",
    createdAt: "2026-12-14 15:00:00", approvedDate: "2026-12-14 15:02:00", refundedAt: null,
    customer: { name: "Ana Souza", email: "ana@x.com", phone: "11999998888", document: null },
    products: [{ id: "bat", name: "Bat Academy", planId: null, planName: null, quantity: 1, priceInCents: 14700 }],
    trackingParameters: { utm_source: "fb", utm_campaign: "C1", sck: `bc_${VID}` },
    commission: { totalPriceInCents: 14700, gatewayFeeInCents: 700, userCommissionInCents: 14000 },
    ...extra,
  };
}

const pedir = (token, corpo) => new Request("https://batfy.test/api-credentials/orders", {
  method: "POST", headers: { "x-api-token": token, "content-type": "application/json" }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
});

test("API UTMify: token errado = 401 API_CREDENTIAL_NOT_FOUND", async () => {
  const env = envFalso();
  const r = await apiUtmify(pedir("x".repeat(40), pedidoUtmify()), env, null, utilFalso());
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { message: "API_CREDENTIAL_NOT_FOUND" });
});

test("API UTMify: grava pedido pago, casa com a visita e guarda as UTMs da visita", async () => {
  const env = envFalso();
  const { token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  const util = utilFalso({ [VID]: { ts: Date.parse("2026-12-14T14:50:00Z"), utms: { utm_source: "fb", utm_campaign: "C1", utm_content: "AD7" }, fbp: "fb.1.1.1", ip: "1.2.3.4", ua: "UA" } });
  const r = await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { OK: true });
  const [p] = await banco(env, "pedidos");
  assert.equal(p.status, "pago");
  assert.equal(p.total_cents, 14700);
  assert.equal(p.casou_por, "visita");
  assert.equal(p.visita_id, VID);
  assert.deepEqual(p.atribuicao, { utm_source: "fb", utm_campaign: "C1", utm_content: "AD7", sck: `bc_${VID}` });
  assert.equal(p.capi_status, "desligado"); // envio à Meta só com a chave da credencial ligada
  assert.equal(util.enviados.length, 0);
});

test("API UTMify: com envio ligado, manda Purchase com as UTMs e marca enviado", async () => {
  const env = envFalso({ META_TOKEN: "x" });
  const { id: idCred, token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  await banco(env, "entrada-compra", { id: idCred, ligado: true }); // 16/12: a chave da credencial decide
  const util = utilFalso({ [VID]: { ts: Date.now(), utms: { utm_campaign: "C1" }, ua: "UA", ip: "1.2.3.4", url: "https://loja.test/oferta" } });
  await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  assert.equal(util.enviados.length, 1);
  assert.equal(util.enviados[0].custom_data.utm_campaign, "C1");
  assert.equal(util.enviados[0].action_source, "website");
  assert.equal(util.enviados[0].event_source_url, "https://loja.test/oferta"); // a Meta recusa "website" sem a URL
  const [p] = await banco(env, "pedidos");
  assert.equal(p.capi_status, "enviado");
  // Reenvio do mesmo pedido pago grava de novo, mas a Meta deduplica pelo event_id estável.
  await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  assert.equal(util.enviados[1].event_id, util.enviados[0].event_id);
});

test("API UTMify: isTest valida e não grava; corpo inválido = 400 com campos", async () => {
  const env = envFalso();
  const { token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  const t = await apiUtmify(pedir(token, pedidoUtmify({ isTest: true })), env, null, utilFalso());
  assert.deepEqual(await t.json(), { OK: true, test: true });
  assert.equal((await banco(env, "pedidos")).length, 0);
  const r = await apiUtmify(pedir(token, pedidoUtmify({ status: "aprovado" })), env, null, utilFalso());
  assert.equal(r.status, 400);
  assert.deepEqual((await r.json()).errors.map((e) => e.field), ["status"]);
  assert.equal((await apiUtmify(pedir(token, "{"), env, null, utilFalso())).status, 400);
});

test("status só avança: Pix gerado atrasado não desfaz o pago; reembolso depois vale; criado_em fixo", async () => {
  const env = envFalso();
  const { token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  const util = utilFalso();
  await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  await apiUtmify(pedir(token, pedidoUtmify({ status: "waiting_payment", approvedDate: null, createdAt: "2026-12-14 16:00:00" })), env, null, util);
  let [p] = await banco(env, "pedidos");
  assert.equal(p.status, "pago");
  await apiUtmify(pedir(token, pedidoUtmify({ status: "refunded", refundedAt: "2026-12-15 10:00:00", createdAt: "2026-12-14 18:00:00" })), env, null, util);
  [p] = await banco(env, "pedidos");
  assert.equal(p.status, "reembolsado");
  assert.equal(p.criado_em, Date.parse("2026-12-14T15:00:00Z"));
  assert.equal(p.reembolsado_em, Date.parse("2026-12-15T10:00:00Z"));
});

test("entrada desativada para de aceitar", async () => {
  const env = envFalso();
  const { id, token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  await banco(env, "entrada-desativar", { id });
  assert.equal((await apiUtmify(pedir(token, pedidoUtmify()), env, null, utilFalso())).status, 401);
});

test("Cakto: grava o pedido pelo callback antigo e NÃO manda Purchase (o fluxo atual já manda)", async () => {
  const env = envFalso({ RASTREIO_ENVIAR_COMPRA: "1" });
  const util = utilFalso({ [VID]: { ts: Date.now(), utms: { utm_content: "R10" } } });
  await registrarDaCakto(env, { event: "purchase_approved", data: { id: "ck-1", amount: 47, callback: VID, customer: { email: "a@b.com" } } }, util);
  const [p] = await banco(env, "pedidos");
  assert.equal(p.plataforma, "Cakto");
  assert.equal(p.casou_por, "visita");
  assert.equal(p.atribuicao.utm_content, "R10");
  assert.equal(p.capi_status, "fluxo_atual");
  assert.equal(util.enviados.length, 0);
});

test("Cakto: evento que não é pedido e erro interno não quebram o webhook", async () => {
  const env = envFalso();
  await registrarDaCakto(env, { event: "checkout_abandonment", data: {} }, utilFalso());
  assert.equal((await banco(env, "pedidos")).length, 0);
  await registrarDaCakto({ RASTREIO: { idFromName: () => 1, get: () => ({ fetch: async () => { throw new Error("caiu"); } }) } },
    { event: "purchase_approved", data: { id: "x", amount: 1 } }, utilFalso());
});

test("API UTMify: sem token da Meta, não finge que enviou", async () => {
  const env = envFalso({});
  const { id: idCred, token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  await banco(env, "entrada-compra", { id: idCred, ligado: true });
  const util = utilFalso({});
  await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  assert.equal(util.enviados.length, 0);
  const [p] = await banco(env, "pedidos");
  assert.equal(p.capi_status, "sem_token");
});

test("Meta: visita sem URL de entrada manda a compra como evento do sistema (website sem URL é recusado)", async () => {
  const env = envFalso({ META_TOKEN: "x" });
  const { id: idCred, token } = await banco(env, "entrada-criar", { nome: "TMB", provedor: "tmb" });
  await banco(env, "entrada-compra", { id: idCred, ligado: true });
  const util = utilFalso({ [VID]: { ts: Date.now(), utms: {}, ua: "UA", ip: "1.2.3.4" } });
  await apiUtmify(pedir(token, pedidoUtmify()), env, null, util);
  assert.equal(util.enviados[0].action_source, "system_generated");
  assert.equal(util.enviados[0].event_source_url, undefined);
});
