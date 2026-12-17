import test from "node:test";
import assert from "node:assert/strict";
import { periodoAnterior, dinheiroPartes, catalogo, montarResumo } from "../src/rastreio/resumo.js";

const agora = Date.parse("2026-12-14T15:30:00Z"); // 12h30 em Brasília

test("período anterior: hoje = ontem até a mesma hora; 7d = 7 dias antes; máximo não compara", () => {
  const h = periodoAnterior("hoje", agora);
  assert.deepEqual(h.dias, ["2026-12-13"]); assert.equal(h.ate, agora - 86400000); assert.equal(h.parcial, true);
  assert.equal(h.desde, Date.parse("2026-12-13T03:00:00Z"));
  const o = periodoAnterior("ontem", agora); assert.deepEqual(o.dias, ["2026-12-12"]);
  const s = periodoAnterior("7d", agora); assert.equal(s.dias.length, 7); assert.equal(s.dias[0], "2026-12-07"); assert.equal(s.dias[6], "2026-12-01");
  assert.equal(periodoAnterior("total", agora), null);
});

test("dinheiro: partes somam o bruto e prejuízo aparece", () => {
  const d = dinheiroPartes({ liquido: 8000, taxas: 1000, imposto: 1000, gasto: 3000, despesas: 0, lucro: 5000 });
  assert.equal(d.base, 10000); assert.deepEqual(d.partes.map((x) => x.id), ["taxas", "imposto", "gasto", "lucro"]);
  assert.equal(Math.round(d.partes.reduce((a, x) => a + x.pct, 0) * 100), 100);
  const p = dinheiroPartes({ liquido: 1000, taxas: 100, imposto: 0, gasto: 3000, despesas: 0, lucro: -2000 });
  assert.equal(p.partes.at(-1).id, "prejuizo"); assert.equal(p.partes.at(-1).cents, 2000);
});

test("cartões mostram ▲▼ contra o anterior e escondem os de gasto quando hoje é parcial", () => {
  const r = montarResumo([{ status: "pago", total_cents: 10000, taxa_cents: 0, criado_em: agora, produtos: [], atribuicao: {} }], { gasto: 20 });
  r.anterior = { liquido: 5000, vendas: 1, cpa: 1000, gasto: 1000, rotulo: "ontem até esta hora", semGasto: true };
  const c = catalogo(r, (x) => x);
  assert.match(c.fat_liquido.html, /▲ 100%/);
  assert.equal(/dif/.test(c.cpa.html), false);
  r.anterior.semGasto = false;
  assert.match(catalogo(r, (x) => x).cpa.html, /dif neg/); // CPA subiu de 10 para 20 = ruim
});

import { vendasAoVivo, aoVivoItens } from "../src/rastreio/resumo.js";
test("ao vivo: últimas vendas pagas e aguardando, mais nova primeiro", () => {
  const p = (id, t, status, extra = {}) => ({ plataforma: "cakto", pedido_id: id, criado_em: t, status, metodo: "pix", total_cents: 4700, produtos: [{ nome: "Curso Principal" }, { nome: "Kit" }], atribuicao: { utm_campaign: "CURSO PRINCIPAL|123" }, ...extra });
  const v = vendasAoVivo([p("a", 1, "pago"), p("b", 3, "aguardando"), p("c", 2, "recusado"), p("d", 4, "reembolsado")]);
  assert.deepEqual(v.map((x) => x.id), ["cakto:b", "cakto:a"]); assert.equal(v[1].mais, 1);
  const h = aoVivoItens(v, (s) => String(s).replace(/</g, "&lt;"));
  assert.match(h, /data-id="cakto:a"/); assert.match(h, /CURSO PRINCIPAL</); assert.ok(!h.includes("|123"));
  assert.match(h, /<tr class="aov-tot"><td>1 VENDA</); assert.match(h, /Aprovada/); assert.match(h, /Pendente/); assert.match(h, /<td>Pix</);
  assert.match(aoVivoItens([], String), /Nenhuma venda/);
});

test("funil fica logo abaixo do ROI (padrão e layout salvo antigo)", async () => {
  const { LAYOUT_PADRAO, funilAbaixoDoRoi } = await import("../src/rastreio/resumo.js");
  for (const l of [LAYOUT_PADRAO.desktop, LAYOUT_PADRAO.mobile]) { const ids = l.map((x) => x[0]); assert.equal(ids.indexOf("funil"), ids.indexOf("roi") + 1); }
  assert.deepEqual(funilAbaixoDoRoi([["funil", 4, 3], ["lucro", 1, 1], ["roi", 1, 1], ["cpa", 1, 1]]), [["lucro", 1, 1], ["roi", 1, 1], ["funil", 2, 4], ["cpa", 1, 1]]);
  assert.deepEqual(funilAbaixoDoRoi([["lucro", 1, 1]]), [["funil", 2, 4], ["lucro", 1, 1]]);
});
