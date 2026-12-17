import test from "node:test";
import assert from "node:assert/strict";
import { diasDoPeriodo, intervaloDoPeriodo, filtrarPedidos, montarResumo, htmlResumo } from "../src/rastreio/resumo.js";

const esc = (s) => String(s ?? "—").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const AGORA = Date.parse("2026-12-14T15:00:00Z"); // 12h em Brasília
const ped = (o) => ({ plataforma: "Cakto", status: "pago", metodo: "pix", criado_em: AGORA, total_cents: 4700, taxa_cents: 300, pais: "BR",
  produtos: [{ nome: "Curso Principal" }], atribuicao: { utm_source: "FB", utm_campaign: "c1" }, ...o });

test("períodos em dias de Brasília", () => {
  assert.deepEqual(diasDoPeriodo("hoje", AGORA), ["2026-12-14"]);
  assert.deepEqual(diasDoPeriodo("ontem", AGORA), ["2026-12-13"]);
  assert.equal(diasDoPeriodo("7d", AGORA).length, 7);
  assert.equal(diasDoPeriodo("mes", AGORA).length, 14);
  assert.equal(diasDoPeriodo("total", AGORA), null);
  const { desde, ate } = intervaloDoPeriodo("hoje", AGORA);
  assert.equal(new Date(desde).toISOString(), "2026-12-14T03:00:00.000Z");
  assert.equal(ate - desde, 86400000);
});

test("resumo: líquido, lucro, CPA, ROAS, ROI, pagamento, horário, país", () => {
  const r = montarResumo([ped({}), ped({ metodo: "cartao", total_cents: 9700, taxa_cents: 500 }), ped({ status: "reembolsado" }), ped({ status: "chargeback" })], { gasto: 50, cliques: 10, funil: { pessoas: 5, anuncio: { pessoas: 4, checkout: 0, pix: 0 } } }, 10);
  assert.equal(r.fat, 14400); assert.equal(r.taxas, 800); assert.equal(r.imposto, 1440);
  assert.equal(r.liquido, 14400 - 800 - 1440); assert.equal(r.gasto, 5000); assert.equal(r.lucro, r.liquido - 5000);
  assert.equal(r.cpa, 2500); assert.equal(r.vendas, 2); assert.equal(r.chargeback, 1); assert.equal(r.reembolsadas, 4700);
  assert.deepEqual(r.pagamento, { pix: 1, cartao: 1 }); assert.equal(r.horario[12], 2); assert.deepEqual(r.paises, { BR: 2 });
  assert.equal(r.funil.vendas, 2); assert.equal(r.funil.pessoas, 4); // funil só com quem veio de anúncio
});

test("filtro de fonte: Meta x sem origem", () => {
  const lista = [ped({}), ped({ atribuicao: {} }), ped({ atribuicao: { utm_source: "google" } })];
  assert.equal(filtrarPedidos(lista, { fonte: "meta" }).length, 1);
  assert.equal(filtrarPedidos(lista, { fonte: "sem" }).length, 1);
  assert.equal(filtrarPedidos(lista, { fonte: "outras" }).length, 1);
});

test("html do resumo tem os blocos da UTMify e escapa produto", () => {
  const r = montarResumo([ped({ produtos: [{ nome: "<b>x</b>" }] })], { gasto: 10 });
  const h = htmlResumo(r, { p: "hoje", fonte: "", plataforma: "", produto: "" }, { plataformas: ["Cakto"], produtos: ["<b>x</b>"] }, esc, "agora");
  for (const t of ["Faturamento Líquido", "Lucro", "CPA", "ROAS", "Gastos com anúncios", "ROI", "Funil de Conversão", "Vendas por País", "Chargeback", "Vendas Reembolsadas", "Vendas por Pagamento", "Imposto sobre vendas", "Taxas", "Vendas por Horário", "Vendas por Produto"]) assert.ok(h.includes(t), t);
  assert.ok(!h.includes("<b>x</b>"));
  assert.ok(h.includes("🇧🇷"));
});

test("funil (Meta Ads): só quem veio de anúncio, para bater com os cliques", async () => {
  const { funilDoAnuncio } = await import("../src/rastreio/resumo.js");
  const funil = { pessoas: 310, checkout: 40, pix: 20, anuncio: { pessoas: 18, checkout: 6, pix: 3 } };
  const pagos = [
    { status: "pago", atribuicao: { utm_source: "FB" }, produtos: [{ nome: "Curso Principal" }] },
    { status: "pago", atribuicao: { utm_source: "ig", utm_medium: "organico" }, produtos: [{ nome: "Curso Principal" }] },
  ];
  const f = funilDoAnuncio(funil, pagos);
  assert.equal(f.pessoas, 18); assert.equal(f.checkout, 6); assert.equal(f.pix, 3); assert.equal(f.vendas, 1);
});

test("funil some com o motivo quando o filtro não combina com ele (produto, plataforma, sem anúncio)", async () => {
  const { metaDoFiltro } = await import("../src/rastreio/resumo.js");
  const g = { gasto: 100, cliques: 20, impressoes: 900 }, funil = { pessoas: 300 };
  assert.equal(metaDoFiltro(g, funil, {}).funil, funil);
  const prod = metaDoFiltro(g, funil, { produto: "Curso" });
  assert.equal(prod.funil, null); assert.match(prod.info.funilOculto, /filtro de produto/); assert.equal(prod.cliques, 20);
  assert.equal(metaDoFiltro(g, funil, { plataforma: "kiwify" }).funil, null);
  const sem = metaDoFiltro(g, funil, { fonte: "sem" });
  assert.deepEqual([sem.gasto, sem.cliques, sem.impressoes, sem.funil], [0, 0, 0, null]);
  assert.equal(metaDoFiltro(g, funil, { fonte: "meta" }).funil, funil);
});

test("contadores: o número vai no metadata e o Resumo lê sem uma leitura por chave (limite de 1000 da Cloudflare)", async () => {
  const { contar, valoresDosContadores } = await import("../src/funil.js");
  const m = new Map(); let gets = 0;
  const env = { VISITAS: { async get(k) { gets += 1; return m.get(k)?.v ?? null; }, async put(k, v, o = {}) { m.set(k, { v, metadata: o.metadata }); } } };
  await contar(env, "pessoas"); await contar(env, "pessoas");
  const [[nome, reg]] = [...m];
  assert.deepEqual(reg.metadata, { n: 2 });
  gets = 0;
  const muitas = Array.from({ length: 1500 }, (_, i) => ({ name: `cont:2026-12-0${i % 9}:ad|x${i}|pessoas`, metadata: { n: 1 } }));
  const v = await valoresDosContadores(env, [{ name: nome, metadata: reg.metadata }, ...muitas]);
  assert.equal(v.reduce((a, b) => a + b, 0), 1502); assert.equal(gets, 0);
  const antigas = Array.from({ length: 1200 }, (_, i) => ({ name: `velha${i}` }));
  await valoresDosContadores(env, antigas);
  assert.equal(gets, 800, "chave antiga sem metadata: no máximo 800 leituras");
});

test("Resumo abre com cada filtro (fonte, produto) e com o período anterior", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { RastreioDB } = await import("../src/rastreio/objeto.js");
  const { rotaPainelRastreio } = await import("../src/rastreio/painel.js");
  const sqlite = new DatabaseSync(":memory:");
  const objeto = new RastreioDB({ storage: { sql: { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) } } });
  const m = new Map();
  const env = {
    RASTREIO: { idFromName: () => "p", get: () => ({ fetch: (u, i) => objeto.fetch(new Request(u, i)) }) },
    VISITAS: { async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } },
  };
  // A comparação com o período anterior roda dentro de try/catch: erro lá some calado. Aqui ele aparece.
  const erros = [], original = console.error;
  console.error = (...a) => erros.push(a.join(" "));
  try {
    for (const q of ["", "?p=7d", "?p=7d&fonte=sem", "?p=30d&fonte=outras", "?p=7d&produto=Curso", "?p=hoje&plataforma=kiwify"]) {
      const url = new URL(`https://x.dev/painel/t${q}`);
      const r = await rotaPainelRastreio(new Request(url), env, url, "t", "", (s) => String(s), "");
      assert.ok(r, q); assert.equal(r.status, 200, q);
    }
  } finally { console.error = original; }
  assert.deepEqual(erros, []);
});

test("filtro por conta de anúncio: só o gasto da conta e as vendas das campanhas dela (id ou nome); funil some", async () => {
  const { somarGasto, contasDosDias, campanhasDaConta, vendaEhDaConta } = await import("../src/rastreio/gasto.js");
  const { filtrarPedidos, metaDoFiltro } = await import("../src/rastreio/resumo.js");
  const dias = [{ dia: "2026-12-15", fonte: "api", gasto: 30, cliques: 3, impressoes: 30, campanhas: [
    { conta: "Conta A", conta_id: "111", campanha: "Campanha A", campanha_id: "900", gasto: 10, cliques: 1, impressoes: 10 },
    { conta: "Conta B", conta_id: "222", campanha: "Campanha B", campanha_id: "901", gasto: 20, cliques: 2, impressoes: 20 }] }];
  assert.deepEqual(contasDosDias(dias), [{ id: "111", nome: "Conta A" }, { id: "222", nome: "Conta B" }]);
  assert.equal(somarGasto(dias, { conta: "222" }).gasto, 20);
  assert.equal(somarGasto(dias, {}).gasto, 30);
  const cc = campanhasDaConta(dias, "111");
  const pedidos = [
    { status: "pago", total_cents: 100, produtos: [{ nome: "X" }], atribuicao: { utm_source: "FB", utm_campaign: "Renomeada|900" } },
    { status: "pago", total_cents: 100, produtos: [{ nome: "X" }], atribuicao: { utm_source: "FB", utm_campaign: "campanha a" } },
    { status: "pago", total_cents: 100, produtos: [{ nome: "X" }], atribuicao: { utm_source: "FB", utm_campaign: "Campanha B|901" } },
    { status: "pago", total_cents: 100, produtos: [{ nome: "X" }], atribuicao: {} }];
  assert.equal(filtrarPedidos(pedidos, { daConta: (p) => vendaEhDaConta(p, cc) }).length, 2);
  assert.equal(metaDoFiltro({ gasto: 10 }, { pessoas: 1 }, { conta: "111" }).funil, null);
});

test("período personalizado do Resumo: 'de_ate' vira a lista de dias, período anterior do mesmo tamanho; data ruim cai em hoje", async () => {
  const { diasDoPeriodo, periodoAnterior } = await import("../src/rastreio/resumo.js");
  assert.deepEqual(diasDoPeriodo("2026-12-01_2026-12-03"), ["2026-12-03", "2026-12-02", "2026-12-01"]);
  assert.deepEqual(periodoAnterior("2026-12-01_2026-12-03").dias, ["2026-11-30", "2026-11-29", "2026-11-28"]);
  assert.equal(diasDoPeriodo("2026-12-05_2026-12-01", Date.parse("2026-12-16T15:00:00Z")).length, 1);
});
