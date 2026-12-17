import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { adaptadorSql } from "../src/rastreio/objeto.js";
import { criarTabelas, registrarEventoRecebido, listarEventos } from "../src/rastreio/banco.js";
import { htmlEventos } from "../src/rastreio/eventos.js";
import { infoCakto } from "../src/rastreio/rotas.js";

function db() {
  const sqlite = new DatabaseSync(":memory:");
  const d = adaptadorSql({ exec: (q, ...b) => ({ toArray: () => (/^\s*(SELECT|PRAGMA)/i.test(q) ? sqlite.prepare(q).all(...b) : (sqlite.prepare(q).run(...b), [])) }) });
  criarTabelas(d);
  return d;
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

test("eventos: grava, filtra e resume por origem/resultado", () => {
  const d = db();
  registrarEventoRecebido(d, { origem: "cakto", evento: "purchase_approved", pedidoId: "a1", produto: "Produto B", valorCents: 9700, statusLido: "pago", resultado: "gravado" }, 1000);
  registrarEventoRecebido(d, { origem: "cakto", evento: "refund_requested", resultado: "ignorado", detalhe: "evento refund_requested não é pedido" }, 2000);
  registrarEventoRecebido(d, { origem: "api:tmb", evento: "paid", resultado: "erro", detalhe: "x" }, 3000);
  const t = listarEventos(d, {});
  assert.equal(t.linhas.length, 3); assert.equal(t.linhas[0].origem, "api:tmb");
  assert.equal(listarEventos(d, { origem: "cakto" }).linhas.length, 2);
  assert.equal(listarEventos(d, { resultado: "gravado" }).linhas[0].valor_cents, 9700);
  assert.equal(t.ultimos.find((x) => x.origem === "cakto").ultimo, 2000);
});

test("eventos: infoCakto não pega dados do comprador", () => {
  const i = infoCakto({ event: "purchase_approved", data: { id: "p9", amount: 97, product: { name: "Produto B" }, customer: { email: "a@b.c", name: "Fulano" } } });
  assert.deepEqual(i, { origem: "cakto", evento: "purchase_approved", pedidoId: "p9", produto: "Produto B", valorCents: 9700 });
});

test("eventos: tela mostra cartões, saúde da Cakto e escapa texto", () => {
  const d = { linhas: [{ recebido_em: Date.parse("2026-12-14T15:00:00Z"), origem: "cakto", evento: "purchase_approved", produto: "<b>x</b>", valor_cents: 4700, resultado: "gravado", detalhe: null, pedido_id: "p1" }],
    resumo: [{ origem: "cakto", resultado: "gravado", n: 1 }], ultimos: [{ origem: "cakto", ultimo: Date.parse("2026-12-14T15:00:00Z") }] };
  const h = htmlEventos(d, { base: "/painel/t", esc, filtros: { p: "hoje", origem: "", resultado: "" }, periodos: { hoje: "Hoje" }, agora: Date.parse("2026-12-14T15:10:00Z") });
  assert.match(h, /há 10 min/); assert.match(h, /Compra aprovada/); assert.match(h, /Venda nova/); assert.match(h, /14\/12 12:00:00/);
  assert.ok(!h.includes("<b>x</b>"));
});
