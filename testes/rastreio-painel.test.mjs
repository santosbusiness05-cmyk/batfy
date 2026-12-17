import test from "node:test";
import assert from "node:assert/strict";
import { htmlPedidos, resumoPedidos, htmlEntradas } from "../src/rastreio/painel.js";

const esc = (s) => String(s ?? "—").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ped = (o) => ({ plataforma: "cakto", pedido_id: "x", status: "pago", metodo: "pix", criado_em: Date.UTC(2026, 11, 14, 15), total_cents: 4700,
  cliente_nome: "Ana", produtos: [{ nome: "Curso Principal" }], atribuicao: {}, casou_por: null, capi_status: "fluxo_atual", ...o });

test("resumo soma só pagos e agrupa por campanha", () => {
  const r = resumoPedidos([ped({ atribuicao: { utm_source: "fb", utm_campaign: "c1" } }), ped({ total_cents: 9700 }), ped({ status: "aguardando" }), ped({ status: "reembolsado" })]);
  assert.equal(r.fat, 14400); assert.equal(r.pagos, 2); assert.equal(r.ticket, 7200);
  assert.equal(r.aguardando, 1); assert.equal(r.reembolsos, 1); assert.equal(r.comOrigem, 1);
  assert.deepEqual(r.campanhas.map((c) => c.nome), ["(sem origem)", "c1"]);
});

test("tela de pedidos escapa nome do cliente e mostra horário de Brasília", () => {
  const h = htmlPedidos([ped({ cliente_nome: "<script>x</script>" })], "hoje", "/painel/t", esc);
  assert.ok(!h.includes("<script>x"));
  assert.ok(h.includes("14/12 12:00"));
  assert.ok(h.includes("R$"));
});

test("token novo aparece só quando acabou de ser criado", () => {
  assert.ok(htmlEntradas([], "/painel/t", esc, "h", "abc123").includes("abc123"));
  assert.ok(!htmlEntradas([], "/painel/t", esc, "h", null).includes("copie agora"));
});

test("pedidos: totais contam todos, tabela mostra só os 500 mais recentes", async () => {
  const { htmlPedidos } = await import("../src/rastreio/painel.js");
  const muitos = Array.from({ length: 600 }, (_, i) => ({ plataforma: "Cakto", pedido_id: "p" + i, status: "pago", metodo: "pix", criado_em: 1e12 - i, total_cents: 100, produtos: [], atribuicao: {} }));
  const html = htmlPedidos(muitos, "total", "/painel/x", (x) => String(x ?? ""));
  assert.match(html, /mostrando os 500 mais recentes de 600/);
  assert.equal((html.match(/<tr><td>/g) || []).length, 500);
  assert.match(html, /<span>Vendas pagas<\/span><b>600<\/b>/);
});
