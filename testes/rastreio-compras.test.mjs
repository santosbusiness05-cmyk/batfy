import test from "node:test";
import assert from "node:assert/strict";
import { agruparCompras, montarResumo } from "../src/rastreio/resumo.js";

const ped = (id, t, cents, email, extra = {}) => ({ plataforma: "cakto", pedido_id: id, criado_em: t, status: "pago", total_cents: cents, email_sha256: email, metodo: "pix", produtos: [{ nome: id }], ...extra });

test("order bump da Cakto (mesmo cliente, mesmo minuto) conta como 1 venda, igual à UTMify", () => {
  const T = 1_800_000_000_000;
  const pedidos = [ped("principal", T, 4657, "a"), ped("kit", T, 1721, "a"), ped("swipe", T + 1000, 1923, "a"), ped("bat", T + 3600e3, 39799, "b"), ped("principal2", T + 7200e3, 4700, "a")];
  assert.equal(agruparCompras(pedidos).length, 3);
  const r = montarResumo(pedidos, { gasto: 53.08 });
  assert.equal(r.vendas, 3); assert.equal(r.pedidosPagos, 5);
  assert.equal(r.cpa, Math.round(5308 / 3));
  assert.equal(r.pagamento.pix, 3);
});

test("ROAS = bruto ÷ gasto e ROI = líquido ÷ gasto (fórmulas da UTMify)", () => {
  const r = montarResumo([ped("x", 1, 10000, "a", { taxa_cents: 1000 })], { gasto: 20 });
  assert.equal(r.roas, 10000 / 2000); assert.equal(r.roi, 9000 / 2000);
});

test("sem cliente identificado, cada pedido é uma venda", () => {
  assert.equal(agruparCompras([ped("a", 1, 100, null), ped("b", 1, 100, null)]).length, 2);
});

test("tabelas (Meta, Campanhas, UTMs, Relatórios) contam order bump como 1 venda", async () => {
  const { montarUtms, montarRelatorio } = await import("../src/rastreio/telas.js");
  const T = 1_800_000_000_000;
  const ps = [ped("a", T, 4657, "a", { atribuicao: { utm_campaign: "C|1" } }), ped("b", T, 1721, "a", { atribuicao: { utm_campaign: "C|1" } })];
  const u = montarUtms(ps, []);
  assert.equal(u.linhas[0].vendas, 1); assert.equal(u.linhas[0].fat, 4657 + 1721);
  const r = montarRelatorio(ps, [], [], { por: "hora" });
  assert.equal(r.linhas.reduce((s, x) => s + x.vendas, 0), 1);
});
