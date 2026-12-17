import { test } from "node:test";
import assert from "node:assert/strict";
import { montarCampanhas, montarContas, montarUtms, montarRelatorio, htmlCampanhas, htmlUtms, htmlRelatorios, csv, metricas } from "../src/rastreio/telas.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dia = "2026-12-12";
const ms = Date.parse(`${dia}T15:00:00Z`);
const dias = [{ dia, fonte: "api", gasto: 68.94, cliques: 27, impressoes: 1098, campanhas: [
  { conta: "Ca 02", campanha: "CURSO PRINCIPAL - TESTE ROSTO 47", campanha_id: "1", gasto: 50, cliques: 20, impressoes: 800 },
  { conta: "Ca 01", campanha: "Outra <x>", campanha_id: "2", gasto: 18.94, cliques: 7, impressoes: 298 }] }];
const ped = (id, utm, cents, status = "pago", taxa = 0) => ({ pedido_id: id, status, total_cents: cents, taxa_cents: taxa, criado_em: ms, atribuicao: { utm_campaign: utm, utm_source: "fb", utm_medium: "conj" }, produtos: [] });
const pedidos = [ped("a", "CURSO PRINCIPAL - TESTE ROSTO 47|1", 4700, "pago", 300), ped("b", "curso principal - teste rosto 47", 4404), ped("c", "Campanha velha", 1000), ped("d", "CURSO PRINCIPAL - TESTE ROSTO 47", 9999, "aguardando")];

test("campanhas: gasto do KV + vendas pela utm_campaign (nome antes do |, sem caixa)", () => {
  const c = montarCampanhas(dias, pedidos);
  const e = c.linhas.find((x) => x.conta === "Ca 02");
  assert.equal(e.gasto, 5000); assert.equal(e.vendas, 2); assert.equal(e.fat, 4400 + 4404);
  assert.equal(e.lucro, 8804 - 5000); assert.equal(e.cpa, 2500); assert.equal(e.cpc, 250);
  assert.equal(c.semCampanha, 1); assert.deepEqual(c.contas, ["Ca 01", "Ca 02"]);
  assert.equal(c.total.gasto, 6894);
  assert.equal(montarCampanhas(dias, pedidos, { conta: "Ca 01" }).linhas.length, 1);
  assert.equal(montarContas(c).length, 2);
  const html = htmlCampanhas({ campanhas: c, contas: montarContas(c) }, { base: "/p", esc, filtros: { p: "hoje", aba: "campanhas", conta: "", nome: "" }, periodos: { hoje: "Hoje" } });
  assert.match(html, /Outra &lt;x&gt;/); assert.doesNotMatch(html, /Outra <x>/); assert.match(html, /1 venda\(s\) com utm_campaign/);
});

test("utms: agrupa, gasto só por campanha, CSV com ; e BOM", () => {
  const u = montarUtms(pedidos, dias, { agrupar: "utm_campaign" });
  assert.equal(u.linhas[0].nome.toLowerCase(), "curso principal - teste rosto 47"); assert.equal(u.linhas[0].vendas, 2); assert.equal(u.linhas[0].gasto, 5000);
  const m = montarUtms(pedidos, dias, { agrupar: "utm_medium" });
  assert.equal(m.linhas.length, 1); assert.equal(m.linhas[0].gasto, 0); assert.equal(m.linhas[0].vendas, 3);
  assert.equal(montarUtms(pedidos, dias, { texto: "velha" }).linhas.length, 1);
  const c = csv([["utm", (x) => x.nome]], u.linhas, ["vendas", "fat"]);
  assert.ok(c.startsWith("﻿utm;vendas;fat\n")); assert.match(c, /Campanha velha;1;10/);
  assert.match(htmlUtms(u, { base: "/p", esc, filtros: { p: "hoje", texto: "" }, periodos: { hoje: "Hoje" }, csvHref: "/x?csv=1" }), /Exportar CSV/);
});

test("relatórios: dia a dia com despesas; por hora só vendas", () => {
  const r = montarRelatorio(pedidos, dias, [{ dia, cents: 1000 }, { dia: "2026-01-01", cents: 999 }], { por: "dia", listaDias: [dia, "2026-12-11"] });
  assert.equal(r.linhas.length, 2); const x = r.linhas.find((l) => l.chave === dia);
  assert.equal(x.gasto, 6894); assert.equal(x.despesas, 1000); assert.equal(x.vendas, 3); assert.equal(x.lucro, 4400 + 4404 + 1000 - 6894 - 1000);
  const h = montarRelatorio(pedidos, dias, [], { por: "hora" }); assert.equal(h.linhas.length, 24); assert.equal(h.linhas[12].vendas, 3);
  const html = htmlRelatorios(r, { esc, filtros: { p: "7d" }, periodos: { "7d": "7" }, csvHref: "/x", linkTodas: "/y" });
  assert.match(html, /12\/12<\/b> <span class="mut">sáb/); assert.match(html, /1 dia\(s\) sem venda nem gasto não aparecem/);
  assert.doesNotMatch(html, /<th>CPM/); assert.match(htmlRelatorios(r, { esc, filtros: { p: "7d", todas: true }, periodos: {}, csvHref: "/x", linkTodas: "/y" }), /<th>CPM/);
  assert.match(htmlRelatorios(h, { esc, filtros: { p: "7d" }, periodos: {}, csvHref: "/x", linkTodas: "/y" }), /barra-t/);
});

test("ROI das tabelas = faturamento ÷ gastos totais (igual à UTMify)", async () => {
  const { metricas } = await import("../src/rastreio/telas.js");
  assert.equal(metricas({ fat: 57410, gasto: 5308 }).roi, 57410 / 5308);
  assert.equal(metricas({ fat: 1000, gasto: 500, despesas: 500 }).roi, 1);
});

test("métricas: margem = lucro ÷ faturamento (não some)", async () => {
  const { metricas } = await import("../src/rastreio/telas.js");
  const m = metricas({ vendas: 2, fat: 10000, gasto: 4000 });
  assert.equal(m.margem, 0.6);
});

