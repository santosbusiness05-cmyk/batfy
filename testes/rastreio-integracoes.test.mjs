// Tela de Integrações com SQLite real (node:sqlite) e KV falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { RastreioDB, banco } from "../src/rastreio/objeto.js";
import { dadosIntegracoes, htmlIntegracoes, UTM_META } from "../src/rastreio/integracoes.js";

function envFalso(extra = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) };
  const objeto = new RastreioDB({ storage: { sql } });
  const m = new Map();
  return {
    RASTREIO: { idFromName: () => "principal", get: () => ({ fetch: (url, init) => objeto.fetch(new Request(url, init)) }) },
    VISITAS: { async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } },
    PIXEL_ID: "123", META_TOKEN: "x", RASTREIO_ENVIAR_COMPRA: "0", ...extra, _kv: m,
  };
}
const pedido = (id, quando, status = "pago") => ({ plataforma: "Cakto", pedidoId: id, status, metodo: "pix", criadoEm: new Date(quando), aprovadoEm: new Date(quando), reembolsadoEm: null, moeda: "BRL", totalCentavos: 4700, taxaCentavos: 0, comissaoCentavos: null,
  cliente: { nome: "A", email: null, telefone: null, documento: null, pais: "BR", ip: null }, produtos: [{ id: "1", nome: "Curso Principal", quantidade: 1, precoCentavos: 4700 }], rastreio: { utm_source: "fb" }, teste: false });

test("integrações: Cakto recebendo, tokens com uso, Meta conectada, abas sem quebrar", async () => {
  const agora = Date.now();
  const env = envFalso();
  await banco(env, "registrar", { pedido: pedido("c1", agora - 3600000), extras: { entrada: "webhook:cakto", atribuicao: { utm_source: "fb" }, capiStatus: "fluxo_atual" } });
  const { id } = await banco(env, "entrada-criar", { nome: "TMB <b>", provedor: "tmb" });
  await banco(env, "registrar", { pedido: { ...pedido("t1", agora - 7200000), plataforma: "TMB" }, extras: { entrada: `api:tmb:${id}`, atribuicao: {}, capiStatus: "desligado" } });
  const ontem = new Date(agora - 3 * 3600000 - 86400000).toISOString().slice(0, 10);
  env._kv.set(`gasto-meta:${ontem}`, JSON.stringify({ campanhas: [{ conta: "Ca 02", campanha: "CURSO PRINCIPAL - X", gasto: 50, cliques: 5, impressoes: 100 }], recebido: agora - 600000 }));
  const d = await dadosIntegracoes(env, agora);
  assert.ok(!d.uso.erro && !d.gasto.erro && !d.entradas.erro);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ctx = (aba) => ({ aba, base: "/painel/t", host: "x.com", esc, env, novo: null });
  const vendas = htmlIntegracoes(d, ctx("vendas")); // aba antiga cai em Webhooks
  assert.match(vendas, /aria-current="page">Webhooks/); assert.match(vendas, /Credenciais de API/);
  assert.match(vendas, /data-plat="cakto"/); assert.match(vendas, /TMB &lt;b&gt;/);
  const anuncios = htmlIntegracoes(d, ctx("anuncios"));
  assert.match(anuncios, /Conectado/); assert.match(anuncios, /Ca 02/); assert.doesNotMatch(anuncios, /TikTok|Google Ads|Kwai/);
  const pixel = htmlIntegracoes(d, ctx("pixel"));
  assert.match(pixel, /Ativado/); assert.match(pixel, /Enviado pelo fluxo da Cakto/);
  const utms = htmlIntegracoes(d, ctx("utms"));
  assert.ok(utms.includes(esc(UTM_META)));
});

test("integrações: banco fora do ar mostra aviso só na parte dele", async () => {
  const env = envFalso({ RASTREIO: { idFromName: () => "p", get: () => ({ fetch: async () => new Response("x", { status: 500 }) }) } });
  const d = await dadosIntegracoes(env);
  assert.ok(d.uso.erro);
  const html = htmlIntegracoes(d, { aba: "webhooks", base: "/p", host: "x", esc: String, env, novo: null });
  assert.match(html, /Não consegui ler estes dados/);
  assert.match(htmlIntegracoes(d, { aba: "anuncios", base: "/p", host: "x", esc: String, env, novo: null }), /Meta Ads/);
});
