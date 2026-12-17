import test from "node:test";
import assert from "node:assert/strict";
import { montarMeta, sinal, htmlMeta, lerSelecao } from "../src/rastreio/meta.js";
import { validarAcao, acaoMeta } from "../src/rastreio/acoes-meta.js";

const est = {
  contas: [{ id: "1", nome: "Ca 02" }],
  campanhas: [
    { id: "111111", conta: "Ca 02", nome: "CURSO PRINCIPAL - TESTE", status: "ACTIVE", efetivo: "ACTIVE", orcamento: null },
    { id: "222222", conta: "Ca 02", nome: "CURSO PRINCIPAL - CBO", status: "PAUSED", efetivo: "PAUSED", orcamento: { tipo: "diario", cents: 5000 } },
  ],
  conjuntos: [
    { id: "333333", campanha_id: "111111", conta: "Ca 02", nome: "Conjunto A", status: "ACTIVE", efetivo: "ACTIVE", orcamento: { tipo: "diario", cents: 2000 } },
    { id: "444444", campanha_id: "222222", conta: "Ca 02", nome: "Conjunto B", status: "ACTIVE", efetivo: "CAMPAIGN_PAUSED", orcamento: null },
  ],
  anuncios: [
    { id: "555555", conjunto_id: "333333", campanha_id: "111111", conta: "Ca 02", nome: "video_47", status: "ACTIVE", efetivo: "ACTIVE" },
    { id: "666666", conjunto_id: "333333", campanha_id: "111111", conta: "Ca 02", nome: "video_48", status: "ACTIVE", efetivo: "ACTIVE" },
    { id: "777777", conjunto_id: "444444", campanha_id: "222222", conta: "Ca 02", nome: "video_49", status: "ACTIVE", efetivo: "CAMPAIGN_PAUSED" },
  ],
};
const linha = (ad, conj, camp, gasto, extra = {}) => ({ conta: "Ca 02", campanha: est.campanhas.find((c) => c.id === camp).nome, campanha_id: camp, conjunto: "x", conjunto_id: conj, anuncio: "y", anuncio_id: ad, gasto, cliques: 10, impressoes: 1000, ic: 4, lpv: 8, pix: 1, ...extra });
const dias = [{ dia: "2026-12-14", anuncios: [linha("555555", "333333", "111111", 20), linha("666666", "333333", "111111", 10), linha("777777", "444444", "222222", 5)] }];
const venda = (atr, total = 4700) => ({ status: "pago", total_cents: total, taxa_cents: 300, atribuicao: atr });
const pedidos = [
  venda({ utm_campaign: "CURSO PRINCIPAL - TESTE", utm_medium: "Conjunto A", utm_content: "outro nome", utm_term: "555555.lp-d" }), // pelo id do anúncio
  venda({ utm_campaign: "CURSO PRINCIPAL - TESTE", utm_medium: "Conjunto A", utm_content: "video_48" }), // pelo nome
  venda({ utm_campaign: "CAMPANHA QUE NAO EXISTE" }),
  { status: "aguardando", total_cents: 4700, atribuicao: { utm_campaign: "CURSO PRINCIPAL - TESTE" } },
];

test("Meta: campanhas somam gasto dos anúncios e vendas casadas", () => {
  const d = montarMeta(dias, est, pedidos, { nivel: "campanhas" });
  const a = d.linhas.find((x) => x.id === "111111");
  assert.equal(a.gasto, 3000); assert.equal(a.vendas, 2); assert.equal(a.fat, 8800); assert.equal(a.ic, 8); assert.equal(a.cpi, 375);
  assert.equal(d.semCampanha, 1);
  assert.equal(d.contagem.campanhas, 2); assert.equal(d.contagem.anuncios, 3);
});

test("Meta: venda vai para o anúncio pelo id da utm_term e pelo nome", () => {
  const d = montarMeta(dias, est, pedidos, { nivel: "anuncios" });
  assert.equal(d.linhas.find((x) => x.id === "555555").vendas, 1);
  assert.equal(d.linhas.find((x) => x.id === "666666").vendas, 1);
  assert.equal(d.linhas.find((x) => x.id === "777777").vendas, 0);
  const c = montarMeta(dias, est, pedidos, { nivel: "conjuntos" });
  assert.equal(c.linhas.find((x) => x.id === "333333").vendas, 2);
});

test("Meta: seleção de campanhas filtra conjuntos e anúncios", () => {
  const sel = lerSelecao(new URLSearchParams("campanhas=222222"));
  const c = montarMeta(dias, est, pedidos, { nivel: "conjuntos", sel });
  assert.deepEqual(c.linhas.map((x) => x.id), ["444444"]);
  const a = montarMeta(dias, est, pedidos, { nivel: "anuncios", sel: { ...sel, conjuntos: ["444444"] } });
  assert.deepEqual(a.linhas.map((x) => x.id), ["777777"]);
});

test("Meta: filtro de status e anúncio apagado aparece pelo gasto", () => {
  const ativos = montarMeta(dias, est, pedidos, { nivel: "campanhas", status: "ativos" });
  assert.deepEqual(ativos.linhas.map((x) => x.id), ["111111"]);
  const d2 = [{ dia: "2026-12-13", anuncios: [{ ...linha("555555", "333333", "111111", 1), anuncio_id: "999999", anuncio: "velho" }] }];
  const a = montarMeta(d2, est, [], { nivel: "anuncios" });
  assert.equal(a.linhas.find((x) => x.id === "999999").efetivo, "DELETED");
});

test("Meta: semáforo", () => {
  assert.equal(sinal({ gasto: 1000, vendas: 1, fat: 2000 }, 2000).txt, "Escalar");
  assert.equal(sinal({ gasto: 1800, vendas: 1, fat: 2000 }, 2000).txt, "Manter");
  assert.equal(sinal({ gasto: 2500, vendas: 1, fat: 2000 }, 2000).txt, "Pausar");
  assert.equal(sinal({ gasto: 2500, vendas: 0, fat: 0 }, 2000).txt, "Pausar");
  assert.equal(sinal({ gasto: 500, vendas: 0, fat: 0 }, 2000).txt, "Aguardando");
  assert.equal(sinal({ gasto: 0, vendas: 0, fat: 0 }, 2000), null);
});

test("Meta: HTML tem abas, interruptor, orçamento e escapa nomes", () => {
  const e2 = JSON.parse(JSON.stringify(est)); e2.campanhas[0].nome = "<script>x</script>";
  const d = montarMeta(dias, e2, [], { nivel: "campanhas" });
  const h = htmlMeta(d, { base: "/painel/t", esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), filtros: { p: "hoje", nivel: "campanhas", conta: "", nome: "", status: "", sel: lerSelecao(new URLSearchParams()) }, periodos: { hoje: "Hoje" }, temToken: true });
  assert.match(h, /data-nivel="conjuntos"[^>]*>.*?<span>Conjuntos<\/span>/);
  assert.match(h, /data-acao="status"/);
  assert.match(h, /data-acao="orcamento"[^>]*data-cents="5000"/);
  assert.match(h, /title="Orçamento nos conjuntos \(ABO\)">N\/A/);
  assert.ok(!h.includes("<script>x</script>"));
});

test("Ações: só objetos da estrutura, valores válidos, orçamento onde existe", () => {
  assert.equal(typeof validarAcao({ tipo: "status", nivel: "campanhas", id: "123456789", valor: "PAUSED" }, est), "string");
  assert.deepEqual(validarAcao({ tipo: "status", nivel: "campanhas", id: "111111", valor: "PAUSED" }, est).campos, { status: "PAUSED" });
  assert.equal(typeof validarAcao({ tipo: "status", nivel: "campanhas", id: "111111", valor: "DELETED" }, est), "string");
  assert.match(validarAcao({ tipo: "orcamento", nivel: "campanhas", id: "111111", valor: 9000 }, est), /conjuntos/);
  assert.deepEqual(validarAcao({ tipo: "orcamento", nivel: "campanhas", id: "222222", valor: 9000 }, est).campos, { daily_budget: "9000" });
  assert.equal(typeof validarAcao({ tipo: "orcamento", nivel: "conjuntos", id: "333333", valor: 100 }, est), "string");
  assert.equal(typeof validarAcao({ tipo: "orcamento", nivel: "anuncios", id: "555555", valor: 9000 }, est), "string");
});

function kvFalso(ini = {}) {
  const m = new Map(Object.entries(ini).map(([k, v]) => [k, JSON.stringify(v)]));
  return { m, get: async (k, t) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
const req = (corpo, origem = "https://x.dev") => new Request("https://x.dev/painel/t/meta-acao", { method: "POST", headers: { "content-type": "application/json", origin: origem }, body: JSON.stringify(corpo) });

test("Ações: chama a Meta, atualiza estrutura e histórico; validar não grava", async () => {
  const kv = kvFalso({ "meta:estrutura": est });
  const chamadas = [];
  const util = { fetch: async (u, o) => { chamadas.push([u, String(o.body)]); return new Response(JSON.stringify({ success: true }), { status: 200 }); } };
  const env = { VISITAS: kv, META_ADS_TOKEN: "tok" };
  const url = new URL("https://x.dev/painel/t/meta-acao");
  let r = await acaoMeta(req({ tipo: "status", nivel: "campanhas", id: "111111", valor: "PAUSED", validar: true }), env, url, util);
  assert.equal((await r.json()).validado, true);
  assert.match(chamadas[0][1], /validate_only/);
  assert.equal(kv.m.has("meta:acoes"), false);
  r = await acaoMeta(req({ tipo: "orcamento", nivel: "campanhas", id: "222222", valor: 7500 }), env, url, util);
  assert.equal((await r.json()).ok, true);
  assert.match(chamadas[1][0], /\/222222$/); assert.match(chamadas[1][1], /daily_budget=7500/);
  const novo = JSON.parse(kv.m.get("meta:estrutura"));
  assert.equal(novo.campanhas.find((c) => c.id === "222222").orcamento.cents, 7500);
  assert.equal(JSON.parse(kv.m.get("meta:acoes"))[0].antes, 5000);
});

test("Ações: recusa sem token, origem de fora e erro da Meta", async () => {
  const url = new URL("https://x.dev/painel/t/meta-acao");
  const kv = kvFalso({ "meta:estrutura": est });
  assert.equal((await acaoMeta(req({}), { VISITAS: kv }, url)).status, 503);
  assert.equal((await acaoMeta(req({}, "https://mal.com"), { VISITAS: kv, META_ADS_TOKEN: "t" }, url)).status, 403);
  const util = { fetch: async () => new Response(JSON.stringify({ error: { message: "x", error_user_msg: "Orçamento baixo" } }), { status: 400 }) };
  const r = await acaoMeta(req({ tipo: "status", nivel: "anuncios", id: "555555", valor: "PAUSED" }), { VISITAS: kv, META_ADS_TOKEN: "t" }, url, util);
  assert.equal(r.status, 502); assert.match((await r.json()).erro, /Orçamento baixo/);
});

import { rotaPainelRastreio } from "../src/rastreio/painel.js";
test("rotas novas chegam no painel novo (não caem no antigo)", async () => {
  const env = { RASTREIO: null };
  for (const sub of ["eventos", "ao-vivo", "meta-acao", "meta-ler"]) {
    const url = new URL(`https://x.dev/painel/t/${sub}`);
    const r = await rotaPainelRastreio(new Request(url), env, url, "t", sub, (s) => s, "");
    assert.notEqual(r, null, sub);
  }
});

// ---- 15/12: paridade com a UTMify (padrão nome|id, produto, restrições, não trackeadas, abas)
const escT = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const filtrosT = (extra = {}) => ({ p: "hoje", nivel: "campanhas", conta: "", nome: "", status: "", sel: lerSelecao(new URLSearchParams()), ...extra });

test("Meta: casa venda pelo padrão nome|id da UTMify (campanha, conjunto e anúncio)", () => {
  const ps = [
    venda({ utm_campaign: "nome velho|222222", utm_medium: "x|444444", utm_content: "y|777777" }),
    venda({ utm_campaign: "renomeada|111111", utm_medium: "Conjunto A|333333" }),
  ];
  const ads = montarMeta(dias, est, ps, { nivel: "anuncios" });
  assert.equal(ads.linhas.find((x) => x.id === "777777").vendas, 1);
  const cj = montarMeta(dias, est, ps, { nivel: "conjuntos" });
  assert.equal(cj.linhas.find((x) => x.id === "333333").vendas, 1);
  const cp = montarMeta(dias, est, ps, { nivel: "campanhas" });
  assert.equal(cp.linhas.find((x) => x.id === "111111").vendas, 1);
  assert.equal(cp.linhas.find((x) => x.id === "222222").vendas, 1);
  assert.equal(cp.naoTrack, 0);
});

test("Meta: vendas não trackeadas separadas por motivo + filtro de produto", () => {
  const ps = [
    { ...venda({ utm_term: "555555.lp-a" }), produtos: [{ nome: "Produto A" }] },
    { ...venda({ utm_term: "666666.lp-a" }), produtos: [{ nome: "Produto B" }] },
    { ...venda({ utm_campaign: "NAO EXISTE" }), produtos: [{ nome: "Produto B" }] },
    { ...venda({}), produtos: [{ nome: "Produto B" }] },
  ];
  const d = montarMeta(dias, est, ps, { nivel: "campanhas" });
  assert.equal(d.semCampanha, 1); assert.equal(d.semUtm, 1); assert.equal(d.naoTrack, 2);
  assert.deepEqual(d.produtosLista, ["Produto A", "Produto B"]);
  const f = montarMeta(dias, est, ps, { nivel: "campanhas", produto: "Produto A" });
  assert.equal(f.linhas.find((x) => x.id === "111111").vendas, 1); assert.equal(f.naoTrack, 0);
});

test("Meta: status 'Com restrições'", () => {
  const e2 = JSON.parse(JSON.stringify(est)); e2.campanhas[1].efetivo = "WITH_ISSUES";
  const d = montarMeta(dias, e2, [], { nivel: "campanhas", status: "restricoes" });
  assert.deepEqual(d.linhas.map((x) => x.id), ["222222"]);
  assert.ok(!montarMeta(dias, e2, [], { nivel: "campanhas", status: "pausados" }).linhas.some((x) => x.id === "222222"));
});

test("Meta HTML: abas renomeadas pela seleção, contador com ×, selo e ações", () => {
  const sel = lerSelecao(new URLSearchParams("campanhas=111111,222222"));
  const d = montarMeta(dias, est, pedidos, { nivel: "conjuntos", sel });
  const h = htmlMeta(d, { base: "/painel/t", esc: escT, filtros: filtrosT({ nivel: "conjuntos", sel }), periodos: { hoje: "Hoje" }, temToken: true });
  assert.match(h, /CJs de 2 campanhas/);
  assert.match(h, /ADs de 2 campanhas/);
  assert.match(h, /2 itens<a href="[^"]*nivel=conjuntos[^"]*" title="Limpar a seleção de campanhas">×<\/a>/);
  assert.match(h, /⚠ 1 venda não trackeada/);
  assert.match(h, /data-massa="PAUSED"/);
  assert.match(h, /data-conta="1"/);
  const vazio = htmlMeta(montarMeta(dias, est, [], { nivel: "contas" }), { base: "/painel/t", esc: escT, filtros: filtrosT({ nivel: "contas" }), periodos: { hoje: "Hoje" } });
  assert.match(vazio, /Todas as vendas trackeadas/);
  assert.ok(!vazio.includes('data-massa="PAUSED"'));
  assert.match(vazio, /mtab sem-st/);
});

test("Meta HTML: período personalizado mostra datas; margem/ROI negativos em vermelho", () => {
  const d = montarMeta(dias, est, [], { nivel: "campanhas" });
  const h = htmlMeta(d, { base: "/painel/t", esc: escT, filtros: filtrosT({ p: "personalizado", de: "2026-12-01", ate: "2026-12-14" }), periodos: { hoje: "Hoje", personalizado: "Personalizado" } });
  assert.match(h, /name="de" value="2026-12-01"/);
  assert.match(h, /name="ate" value="2026-12-14"/);
  assert.match(h, /href="[^"]*p=personalizado&amp;de=2026-12-01&amp;ate=2026-12-14/);
  assert.match(h, /data-col="roi"><span class="neg">0,00<\/span>/); // ROI da UTMify = fat ÷ gasto; abaixo de 1 = vermelho
});

test("Meta: utm_term com id do CONJUNTO (template de UTM do Batfy) casa conjunto, campanha e anúncio pelo nome", () => {
  const ps = [venda({ utm_campaign: "organico", utm_content: "video_48", utm_term: "333333.lp-a" })];
  const cj = montarMeta(dias, est, ps, { nivel: "conjuntos" });
  assert.equal(cj.linhas.find((x) => x.id === "333333").vendas, 1);
  assert.equal(montarMeta(dias, est, ps, { nivel: "campanhas" }).linhas.find((x) => x.id === "111111").vendas, 1);
  assert.equal(montarMeta(dias, est, ps, { nivel: "anuncios" }).linhas.find((x) => x.id === "666666").vendas, 1);
  assert.equal(cj.naoTrack, 0);
});

test("Meta: fora do Máximo só aparece o que gastou ou vendeu (igual UTMify); totais no formato deles", () => {
  const d0 = [{ dia: "2026-12-14", anuncios: [linha("555555", "333333", "111111", 20)] }];
  const d = montarMeta(d0, est, [], { nivel: "campanhas", movimento: true });
  assert.deepEqual(d.linhas.map((x) => x.id), ["111111"]);
  assert.equal(montarMeta(d0, est, [], { nivel: "campanhas" }).linhas.length, 2);
  assert.equal(montarMeta(d0, est, [], { nivel: "contas", movimento: true }).linhas.length, 1);
  const h = htmlMeta(montarMeta(dias, est, [], { nivel: "campanhas" }), { base: "/painel/t", esc: escT, filtros: filtrosT(), periodos: { hoje: "Hoje" }, temToken: true });
  assert.match(h, /<b>2 CAMPANHAS<\/b>/);
  assert.match(h, /<td class="corc">R\$\s50,00<\/td>/);
  assert.match(h, /Nome da Campanha/); assert.match(h, /Período de Visualização/);
  assert.match(h, /class="mab2 on"/);
  assert.ok(!h.includes("Criativos ↗"));
});

test("Campanhas: ROAS = faturamento bruto ÷ gasto (igual ao Resumo)", async () => {
  const { COLUNAS_META } = await import("../src/rastreio/meta.js");
  const roas = COLUNAS_META.find((c) => c[0] === "roas");
  assert.match(roas[4], /bruto/);
  const a = montarMeta(dias, est, pedidos, { nivel: "campanhas" }).linhas.find((x) => x.id === "111111");
  assert.equal(a.bruto, 9400); assert.equal(a.fat, 8800); // 2 vendas de R$ 47 com R$ 3 de taxa
  assert.equal(a.roas, a.bruto / a.gasto); assert.ok(a.roas > a.fat / a.gasto);
});

import { imagemDoCriativo } from "../src/rastreio/leitor-meta.js";
test("criativos: miniatura do anúncio e etiqueta verde com as vendas do dia", () => {
  assert.equal(imagemDoCriativo({ thumbnail_url: "https://scontent.x/a.jpg" }), "https://scontent.x/a.jpg");
  assert.equal(imagemDoCriativo({ image_url: "https://i/b.png", thumbnail_url: "https://t/c.jpg" }), "https://i/b.png");
  assert.equal(imagemDoCriativo({ thumbnail_url: "javascript:alert(1)" }), "");
  assert.equal(imagemDoCriativo(undefined), "");
  const comImg = { ...est, anuncios: est.anuncios.map((a) => (a.id === "555555" ? { ...a, img: "https://scontent.x/a.jpg" } : a)) };
  const d = montarMeta(dias, comImg, pedidos, { nivel: "anuncios" });
  const h = htmlMeta(d, { base: "/painel/t", esc: escT, filtros: filtrosT({ nivel: "anuncios" }), periodos: { hoje: "Hoje" } });
  assert.match(h, /<img src="https:\/\/scontent\.x\/a\.jpg"/);
  assert.match(h, /class="mvend">✓ 1 venda hoje</);
  assert.match(h, /mthumb vazio/); // anúncio sem imagem ganha o quadradinho vazio
});

import { gravarGasto } from "../src/rastreio/gasto.js";
test("criativos: a imagem do anúncio sobrevive à gravação (só https)", async () => {
  const kv = new Map();
  const env = { VISITAS: { get: async (k, t) => (kv.has(k) ? (t === "json" ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => kv.set(k, v), list: async () => ({ keys: [] }) } };
  await gravarGasto(env, { dias: { "2026-12-17": [] }, anuncios: {}, estrutura: { contas: [], campanhas: [], conjuntos: [], anuncios: [{ id: "1", nome: "a", status: "ACTIVE", efetivo: "ACTIVE", img: "https://x/a.jpg" }, { id: "2", nome: "b", status: "ACTIVE", efetivo: "ACTIVE", img: "javascript:1" }] } });
  const est = JSON.parse(kv.get("meta:estrutura"));
  assert.equal(est.anuncios[0].img, "https://x/a.jpg");
  assert.equal(est.anuncios[1].img, undefined);
});
