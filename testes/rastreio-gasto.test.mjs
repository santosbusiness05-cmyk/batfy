import test from "node:test";
import assert from "node:assert/strict";
import { escolherFonteDoDia, campanhaEhDoProduto, somarGasto, guardarGasto, gastoPorDia } from "../src/rastreio/gasto.js";
import { filtrarPedidos, montarResumo } from "../src/rastreio/resumo.js";

const kv = (inicial = {}) => {
  const m = new Map(Object.entries(inicial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    m,
    async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
};

test("gasto do dia: vale a fonte com mais gasto; API e monitor trazem campanhas, UTMify não", () => {
  const api = { campanhas: [{ campanha: "CURSO PRINCIPAL - A", gasto: 70, cliques: 10, impressoes: 900 }, { campanha: "VELHAS CBO", gasto: 20, cliques: 3, impressoes: 100 }], recebido: 5 };
  const monitor = { gasto: 70, anuncios: [{ campanha: "CURSO PRINCIPAL - A", gasto: 70, cliques: 10, impressoes: 900 }], recebido: 9 };
  const utmify = { gasto: 91.5 };
  const d = escolherFonteDoDia("2026-12-10", { api, monitor, utmify });
  assert.equal(d.fonte, "api"); assert.equal(d.gasto, 90); assert.equal(d.cliques, 13);
  assert.equal(escolherFonteDoDia("2026-12-10", { monitor, utmify }).fonte, "monitor");
  assert.equal(escolherFonteDoDia("2026-12-10", { utmify }).fonte, "utmify");
  const soMonitor = escolherFonteDoDia("2026-12-14", { monitor: { gasto: 80, anuncios: [{ campanha: "CURSO PRINCIPAL - A", gasto: 70 }] } });
  assert.equal(soMonitor.fonte, "monitor"); assert.equal(soMonitor.gasto, 80); // sobra do monitor vira "outros anúncios"
  assert.equal(escolherFonteDoDia("2026-12-01", {}).gasto, 0);
});

test("campanha → produto: pelo nome (sem acento, sem 'de') ou pela venda que veio dela", () => {
  assert.ok(campanhaEhDoProduto("CURSO PRINCIPAL - VIDEOS LEVA 5 - CBO", "Curso Principal"));
  assert.ok(campanhaEhDoProduto("BAT ACADEMY - CBO", "BatAcademy"));
  assert.ok(!campanhaEhDoProduto("VELHAS - CBO 3", "Curso Principal"));
  assert.ok(campanhaEhDoProduto("CAMPANHA ORAÇÕES", "Web Start", new Set(["campanha orações"])));
  assert.ok(campanhaEhDoProduto("qualquer", ""));
});

test("somar gasto com filtro de produto: só campanhas dele; dia sem campanha fica de fora e é avisado", () => {
  const dias = [
    escolherFonteDoDia("2026-04-02", { utmify: { gasto: 112.32 } }),
    escolherFonteDoDia("2026-12-09", { api: { campanhas: [{ campanha: "CURSO PRINCIPAL - A", gasto: 76.14, cliques: 9, impressoes: 1 }, { campanha: "VELHAS", gasto: 5, cliques: 1, impressoes: 1 }] } }),
  ];
  const todos = somarGasto(dias);
  assert.equal(todos.gasto, 193.46); assert.equal(todos.dias, 2); assert.equal(todos.primeiroDia, "2026-04-02");
  const principal = somarGasto(dias, { produto: "Curso Principal" });
  assert.equal(principal.gasto, 76.14); assert.equal(principal.cliques, 9); assert.equal(principal.semCampanha, 112.32); assert.equal(principal.dias, 1);
});

test("POST /gasto grava gasto-meta:<dia> e recusa lixo", async () => {
  const env = { VISITAS: kv() };
  const req = (corpo) => new Request("https://x/painel/t/gasto", { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
  let r = await guardarGasto(req({ dias: { "2026-12-08": [{ conta: "Ca 02", campanha: "CURSO PRINCIPAL - A", gasto: "40.05", cliques: 4 }] } }), env);
  assert.equal(r.status, 200);
  const salvo = JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-08"));
  assert.equal(salvo.campanhas[0].gasto, 40.05); assert.ok(salvo.recebido);
  assert.equal((await guardarGasto(req("{x"), env)).status, 400);
  assert.equal((await guardarGasto(req({ dias: { "08/12/2026": [] } }), env)).status, 400);
  assert.equal((await guardarGasto(req({ dias: {} }), env)).status, 400);
  const lidos = await gastoPorDia(env, null);
  assert.equal(lidos.length, 1); assert.equal(lidos[0].fonte, "api");
});

test("teste de integração (R$ 0) não entra; order bump divide o valor entre os produtos", () => {
  const ped = (id, total, produtos, extra = {}) => ({ plataforma: "Cakto", pedido_id: id, status: "pago", total_cents: total, produtos, atribuicao: {}, criado_em: 1797200000000, ...extra });
  const lista = [
    ped("t", 0, [{ nome: "Test Integration", precoCentavos: 0 }], { status: "aguardando" }),
    ped("a", 5903, [{ nome: "Curso Principal", precoCentavos: 2952, quantidade: 1 }, { nome: "Kit Vendedor WhatsApp", precoCentavos: 2952, quantidade: 1 }]),
    ped("b", 4700, [{ nome: "Curso Principal", precoCentavos: 4700 }]),
  ];
  const f = filtrarPedidos(lista, {});
  assert.equal(f.length, 2);
  const r = montarResumo(f, { gasto: 50 });
  const principal = r.produtos.find((p) => p.nome === "Curso Principal"), kit = r.produtos.find((p) => p.nome === "Kit Vendedor WhatsApp");
  assert.equal(principal.vendas, 2); assert.equal(principal.cents + kit.cents, r.fat);
  assert.equal(r.fat, 10603); assert.equal(r.vendas, 2); assert.equal(r.cpa, 2500);
  assert.equal(filtrarPedidos(lista, { produto: "Curso Principal" }).length, 2);
});

test("Meta paga: ig + organico não conta; CPA sem gasto é vazio", async () => {
  const { ehMeta } = await import("../src/rastreio/resumo.js");
  assert.ok(ehMeta({ utm_source: "fb", utm_campaign: "CURSO PRINCIPAL - X" }));
  assert.ok(!ehMeta({ utm_source: "ig", utm_campaign: "organico" }));
  assert.ok(!ehMeta({ utm_source: "google" }));
  const r = montarResumo([{ status: "pago", total_cents: 100, produtos: [], atribuicao: {}, criado_em: 1 }], { gasto: 0 });
  assert.equal(r.cpa, null);
});
