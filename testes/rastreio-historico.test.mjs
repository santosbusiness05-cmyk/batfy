import { test } from "node:test";
import assert from "node:assert/strict";
import { montarResumo, aplicarHistorico, catalogo } from "../src/rastreio/resumo.js";

const ate = Date.parse("2026-12-15T03:00:00Z");
const base = () => montarResumo([{ status: "pago", total_cents: 10000, taxa_cents: 0, criado_em: ate - 5000, produtos: [], atribuicao: {} }], { gasto: 50 });

test("histórico: Máximo soma o informado e, sem gasto de antes, não inventa lucro", () => {
  const r = aplicarHistorico(base(), { informado: { cents: 63011070, ate }, depoisCents: 5903, gastoInformado: null });
  assert.equal(r.liquido, 63016973);
  assert.equal(r.lucro, null); assert.equal(r.roas, null); assert.equal(r.roi, null);
  const c = catalogo(r, String);
  assert.ok(!/todas as contas/.test(c.fat_liquido.html));
  assert.match(c.lucro.html, />—</); assert.match(c.lucro.html, /falta o gasto em anúncios/);
  assert.ok(!/class="nota"/.test(c.gasto.html)); // Yuri 17/12: sem texto embaixo do gasto
});

test("histórico: com gasto informado, lucro e ROAS fecham com o total", () => {
  const r = aplicarHistorico(base(), { informado: { cents: 63011070, ate }, depoisCents: 0, gastoInformado: { cents: 15000000 }, gastoDepoisCents: 1000 });
  assert.equal(r.gasto, 15001000); assert.equal(r.lucro, 63011070 - 15001000);
  assert.ok(Math.abs(r.roas - 63011070 / 15001000) < 1e-9);
  const e = aplicarHistorico(base(), { informado: { cents: 63011070, ate }, depoisCents: 0, gastoInformado: { cents: 3200000, aprox: true } });
  assert.equal(e.lucro, 59811070);
  const c = catalogo(e, String);
  assert.match(c.lucro.html, /R\$\s598\.110,70/); assert.ok(!/estimado/.test(c.lucro.html));
  assert.ok(!/antes do rastreio/.test(c.gasto.html));
});

test("histórico: sem valor informado não muda nada", () => {
  const r0 = base();
  assert.deepEqual(aplicarHistorico(r0, { informado: null }), r0);
});
