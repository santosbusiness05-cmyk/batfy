import { test } from "node:test";
import assert from "node:assert/strict";
import { lerValor, curto, montarBarra, htmlBarra, fimDoDia } from "../src/rastreio/faturamento.js";

test("barra: lê o valor em vários jeitos de escrever", () => {
  assert.equal(lerValor("498.312,45"), 49831245);
  assert.equal(lerValor("R$ 498.312"), 49831200);
  assert.equal(lerValor("498312.45"), 49831245);
  assert.equal(lerValor("498k"), 49800000);
  assert.equal(lerValor("1,2m"), 120000000);
  assert.equal(lerValor("abc"), null); assert.equal(lerValor(""), null); assert.equal(lerValor("-5"), null);
});

test("barra: total = informado + vendas depois; meta é o próximo degrau; texto como a UTMify", () => {
  const b = montarBarra({ informado: { cents: 49831245, ate: fimDoDia("2026-12-14") }, depois: 5903 });
  assert.equal(b.total, 49837148); assert.equal(b.meta, 100000000);
  assert.equal(curto(b.total), "R$ 498,3K"); assert.equal(curto(10387703), "R$ 103,8K"); assert.equal(curto(150000000), "R$ 1,5M");
  const html = htmlBarra(b, "/painel/t", String);
  assert.match(html, /R\$ 498,3K \/ R\$ 1M/); assert.match(html, /informado por você até 14\/12\/2026/);
  const sem = montarBarra({ informado: null, depois: 10401778 });
  assert.equal(sem.meta, 100000000); assert.match(htmlBarra(sem, "/p", String), /R\$ 104,0K \/ R\$ 1M/);
});

test("barra: só leitura, sem formulário de edição", () => {
  const html = htmlBarra(montarBarra({ informado: { cents: 100, ate: fimDoDia("2026-12-14") }, depois: 0 }), "/p", String);
  assert.doesNotMatch(html, /<form|<input|Salvar|faturamento"/);
});

test("barra: mostra a divisão por conta, sem marcar aproximado ", () => {
  const b = montarBarra({ informado: { cents: 63011070, ate: fimDoDia("2026-12-14"), partes: [{ nome: "Cakto (conta 1)", cents: 17363605 }, { nome: "TMB", cents: 5000000, aprox: true }] }, depois: 0 });
  const html = htmlBarra(b, "/p", (x) => String(x));
  assert.match(html, /R\$ 630,1K \/ R\$ 1M/);
  assert.match(html, /Cakto \(conta 1\)<\/span><b>R\$\s173\.636,05/);
  assert.ok(html.includes("TMB") && !html.includes("aprox."));
});
