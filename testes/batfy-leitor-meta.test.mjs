// Leitor do gasto da Meta dentro do Batfy: API falsa, nada vai à internet.
import test from "node:test";
import assert from "node:assert/strict";
import { lerDaMeta, atualizarGasto } from "../src/rastreio/leitor-meta.js";
import { gastoPorDia } from "../src/rastreio/gasto.js";

const kv = () => {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } };
};
const AGORA = Date.parse("2026-12-16T15:00:00Z"); // 12h em Brasília

function metaFalsa({ falhaConta } = {}) {
  const chamadas = [];
  const f = async (url) => {
    const u = new URL(url); chamadas.push(u.pathname + "?" + u.searchParams.get("time_range"));
    assert.equal(u.searchParams.get("access_token"), "tok");
    const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
    if (u.pathname.endsWith("/me/adaccounts")) return json({ data: [{ account_id: "111", name: "Conta A" }, { account_id: "222", name: "Conta B" }] });
    if (u.pathname.endsWith("/act_222/insights") && falhaConta) return json({ error: { message: "sem permissão" } }, 400);
    if (u.pathname.endsWith("/insights")) {
      const pagina2 = u.searchParams.get("after") === "p2";
      if (!pagina2) return json({ data: [
        { date_start: "2026-12-16", campaign_id: "c1", campaign_name: "Camp|c1", adset_id: "s1", adset_name: "Conj", ad_id: "a1", ad_name: "AD1", spend: "10.50", impressions: "1000", inline_link_clicks: "30",
          actions: [{ action_type: "landing_page_view", value: "12" }, { action_type: "omni_landing_page_view", value: "12" }, { action_type: "initiate_checkout", value: "3" }] },
        { date_start: "2026-12-15", campaign_id: "c1", campaign_name: "Camp|c1", ad_id: "a0", spend: "0", impressions: "0" },
      ], paging: { next: url + "&after=p2" } });
      return json({ data: [{ date_start: "2026-12-16", campaign_id: "c1", campaign_name: "Camp|c1", ad_id: "a2", ad_name: "AD2", spend: "4.50", impressions: "500", clicks: "9" }] });
    }
    if (u.pathname.endsWith("/campaigns")) return json({ data: [{ id: "c1", name: "Camp|c1", status: "ACTIVE", effective_status: "ACTIVE", daily_budget: "5000" }] });
    if (u.pathname.endsWith("/adsets")) return json({ data: [{ id: "s1", name: "Conj", campaign_id: "c1", status: "ACTIVE", effective_status: "ACTIVE" }] });
    if (u.pathname.endsWith("/ads")) return json({ data: [{ id: "a1", name: "AD1", adset_id: "s1", campaign_id: "c1", status: "ACTIVE", effective_status: "ACTIVE" }] });
    return json({ error: { message: "rota inesperada " + u.pathname } }, 404);
  };
  return { f, chamadas };
}

test("lê gasto por campanha e por anúncio (com paginação, LPV sem somar sinônimo) e a estrutura", async () => {
  const { f } = metaFalsa();
  const env = { META_ADS_TOKEN: "tok", META_CONTAS: "111" };
  const r = await lerDaMeta(env, { agora: AGORA, fetch: f });
  assert.deepEqual(Object.keys(r.dias).sort(), ["2026-12-14", "2026-12-15", "2026-12-16"]);
  assert.deepEqual(r.dias["2026-12-16"], [{ conta: "Conta A", conta_id: "111", campanha: "Camp|c1", campanha_id: "c1", gasto: 15, cliques: 39, impressoes: 1500 }]);
  assert.equal(r.anuncios["2026-12-16"].length, 2);
  assert.equal(r.anuncios["2026-12-16"][0].lpv, 12); assert.equal(r.anuncios["2026-12-16"][0].ic, 3);
  assert.deepEqual(r.dias["2026-12-15"], []); // dia sem gasto vai vazio (zera)
  assert.equal(r.estrutura.campanhas[0].orcamento.cents, 5000);
  assert.equal(r.resumo.contas, 1); assert.equal(r.resumo.total, 15);
});

test("atualizarGasto grava no mesmo lugar que o robô gravava e anota a leitura; conta com erro vira aviso", async () => {
  const { f } = metaFalsa({ falhaConta: true });
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  const r = await atualizarGasto(env, { agora: AGORA, fetch: f });
  assert.equal(r.ok, true); assert.equal(r.contas, 2);
  assert.match(r.avisos.join(" "), /Conta B: sem permissão/);
  const porDia = await gastoPorDia(env, ["2026-12-16"]);
  assert.equal(JSON.stringify(porDia).includes("15"), true);
  const leitura = JSON.parse(env.VISITAS.m.get("meta:leitura"));
  assert.equal(leitura.ok, true); assert.ok(leitura.quando);
});

test("histórico longo vai em janelas de 90 dias; sem token não chama a Meta", async () => {
  const { f, chamadas } = metaFalsa();
  await lerDaMeta({ META_ADS_TOKEN: "tok", META_CONTAS: "111" }, { desde: "2026-06-01", agora: AGORA, fetch: f });
  const janelas = new Set(chamadas.filter((c) => c.includes("/insights")).map((c) => c.split("?")[1]));
  assert.equal(janelas.size, 3); // 01/06 a 16/12 = 199 dias
  const env = { VISITAS: kv() };
  assert.deepEqual(await atualizarGasto(env, { fetch: () => assert.fail("chamou a Meta") }), { ok: false, erro: "falta o segredo META_ADS_TOKEN" });
});

test("erro da Meta (token vencido) fica anotado, sem derrubar o cron", async () => {
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  const r = await atualizarGasto(env, { agora: AGORA, fetch: async () => new Response(JSON.stringify({ error: { message: "Error validating access token" } }), { status: 400 }) });
  assert.equal(r.ok, false); assert.match(r.erro, /validating access token/);
  assert.equal(JSON.parse(env.VISITAS.m.get("meta:leitura")).ok, false);
});

test("conta que falha mantém o gasto, os anúncios e a estrutura de antes; leitura fica parcial", async () => {
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  const antes = { campanhas: [{ conta: "Conta B", campanha: "Velha|9", campanha_id: "9", gasto: 40, cliques: 4, impressoes: 400 }, { conta: "Conta A", campanha: "Camp|c1", campanha_id: "c1", gasto: 1, cliques: 1, impressoes: 1 }], recebido: 1 };
  await env.VISITAS.put("gasto-meta:2026-12-16", JSON.stringify(antes));
  await env.VISITAS.put("gasto-meta-ads:2026-12-16", JSON.stringify({ anuncios: [{ conta: "Conta B", anuncio_id: "z", gasto: 40 }], recebido: 1 }));
  await env.VISITAS.put("meta:estrutura", JSON.stringify({ contas: [{ id: "222", nome: "Conta B" }], campanhas: [{ id: "9", conta: "Conta B", nome: "Velha|9" }], conjuntos: [], anuncios: [] }));
  const { f } = metaFalsa({ falhaConta: true });
  const f2 = async (url) => (new URL(url).pathname.includes("act_222") ? new Response(JSON.stringify({ error: { message: "sem permissão" } }), { status: 400 }) : f(url));
  const r = await atualizarGasto(env, { agora: AGORA, fetch: f2 });
  assert.equal(r.ok, true); assert.equal(r.parcial, true);
  const dia = JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-16")).campanhas;
  assert.deepEqual(dia.map((c) => `${c.conta}:${c.gasto}`).sort(), ["Conta A:15", "Conta B:40"]); // B mantida; A atualizada, sem duplicar a velha
  assert.equal(JSON.parse(env.VISITAS.m.get("gasto-meta-ads:2026-12-16")).anuncios.filter((x) => x.conta === "Conta B").length, 1);
  const est = JSON.parse(env.VISITAS.m.get("meta:estrutura"));
  assert.ok(est.campanhas.some((c) => c.conta === "Conta B")); assert.ok(est.campanhas.some((c) => c.conta === "Conta A"));
});

test("todas as contas falham: leitura vira erro e nada do gasto antigo some", async () => {
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  await env.VISITAS.put("gasto-meta:2026-12-16", JSON.stringify({ campanhas: [{ conta: "Conta A", campanha: "X", campanha_id: "1", gasto: 30, cliques: 0, impressoes: 0 }], recebido: 1 }));
  const { f } = metaFalsa();
  const f2 = async (url) => (new URL(url).pathname.includes("/act_") ? new Response(JSON.stringify({ error: { message: "bloqueada" } }), { status: 400 }) : f(url));
  const r = await atualizarGasto(env, { agora: AGORA, fetch: f2 });
  assert.equal(r.ok, false); assert.match(r.erro, /nenhuma conta leu/);
  assert.equal(JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-16")).campanhas[0].gasto, 30);
});

test("histórico: conta que falha numa janela e lê na outra não duplica; mesmo nome em outra conta não se mistura", async () => {
  const env = { META_ADS_TOKEN: "tok", META_CONTAS: "111", VISITAS: kv() };
  // gravado antes: 2026-07-01 (janela que vai falhar) e 2026-12-16 (janela que vai ler), da Conta A com id
  await env.VISITAS.put("gasto-meta:2026-07-01", JSON.stringify({ campanhas: [{ conta: "Conta A", conta_id: "111", campanha: "Velha|7", campanha_id: "7", gasto: 20, cliques: 0, impressoes: 0 }], recebido: 1 }));
  await env.VISITAS.put("gasto-meta:2026-12-16", JSON.stringify({ campanhas: [{ conta: "Conta A", conta_id: "111", campanha: "Camp|c1", campanha_id: "c1", gasto: 9, cliques: 0, impressoes: 0 },
    { conta: "Conta A", conta_id: "999", campanha: "Homônima|5", campanha_id: "5", gasto: 3, cliques: 0, impressoes: 0 }], recebido: 1 }));
  const { f } = metaFalsa();
  const f2 = async (url) => {
    const u = new URL(url);
    if (u.searchParams.get("after") === "quebra") return new Response(JSON.stringify({ error: { message: "limite" } }), { status: 400 }); // página 2 falha
    if (u.pathname.endsWith("/insights") && JSON.parse(u.searchParams.get("time_range")).since === "2026-06-01")
      return new Response(JSON.stringify({ data: [{ date_start: "2026-07-01", campaign_id: "x", campaign_name: "Outra", ad_id: "q", spend: "5", impressions: "10" }], paging: { next: url + "&after=quebra" } }));
    return f(url);
  };
  const r = await atualizarGasto(env, { desde: "2026-06-01", agora: AGORA, fetch: f2 });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.parcial, true);
  const dez = JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-16")).campanhas;
  assert.deepEqual(dez.map((c) => `${c.conta_id}:${c.gasto}`), ["111:15"]); // leu nesta janela: só o novo, sem o 9 velho
  const jul = env.VISITAS.m.get("gasto-meta:2026-07-01");
  assert.equal(jul && JSON.parse(jul).campanhas[0].gasto, 20); // janela que falhou: dia não foi regravado
});

test("registro antigo sem id de conta: conta que falhou e homônima que leu ficam as duas, sem duplicar", async () => {
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  // Antes do id existir: "Conta A" era o nome das DUAS contas (111 lê, 222 vai falhar e se chama "Conta A" também).
  await env.VISITAS.put("gasto-meta:2026-12-16", JSON.stringify({ campanhas: [
    { conta: "Conta A", campanha: "Camp|c1", campanha_id: "c1", gasto: 9, cliques: 0, impressoes: 0 },   // da 111 (vai vir nova)
    { conta: "Conta A", campanha: "Da222|z", campanha_id: "z", gasto: 40, cliques: 0, impressoes: 0 },  // da 222 (vai falhar)
  ], recebido: 1 }));
  const { f } = metaFalsa();
  const f2 = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/me/adaccounts")) return new Response(JSON.stringify({ data: [{ account_id: "111", name: "Conta A" }, { account_id: "222", name: "Conta A" }] }));
    if (u.pathname.includes("act_222")) return new Response(JSON.stringify({ error: { message: "sem permissão" } }), { status: 400 });
    return f(url);
  };
  const r = await atualizarGasto(env, { agora: AGORA, fetch: f2 });
  assert.equal(r.parcial, true);
  const dia = JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-16")).campanhas;
  assert.deepEqual(dia.map((c) => `${c.campanha_id}:${c.gasto}`).sort(), ["c1:15", "z:40"]); // c1 atualizada (sem o 9), z da que falhou mantida
});

test("campanha de conta que leu volta com gasto zero: o gasto antigo dela (sem id de conta) não fica", async () => {
  const env = { META_ADS_TOKEN: "tok", VISITAS: kv() };
  await env.VISITAS.put("gasto-meta:2026-12-15", JSON.stringify({ campanhas: [
    { conta: "Conta A", campanha: "Camp|c1", campanha_id: "c1", gasto: 12, cliques: 0, impressoes: 0 }, // da 111; a Meta agora diz zero
    { conta: "Conta A", campanha: "Da222|z", campanha_id: "z", gasto: 40, cliques: 0, impressoes: 0 },
  ], recebido: 1 }));
  const { f } = metaFalsa();
  const f2 = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/me/adaccounts")) return new Response(JSON.stringify({ data: [{ account_id: "111", name: "Conta A" }, { account_id: "222", name: "Conta A" }] }));
    if (u.pathname.includes("act_222")) return new Response(JSON.stringify({ error: { message: "sem permissão" } }), { status: 400 });
    return f(url); // 111: em 15/12 a campanha c1 vem com spend 0
  };
  await atualizarGasto(env, { agora: AGORA, fetch: f2 });
  const dia = JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-15")).campanhas;
  assert.deepEqual(dia.map((c) => `${c.campanha_id}:${c.gasto}`), ["z:40"]);
});

test("conta cujo gasto falha mas a lista de campanhas lê: o gasto antigo dela continua", async () => {
  const env = { META_ADS_TOKEN: "tok", META_CONTAS: "111", VISITAS: kv() };
  await env.VISITAS.put("gasto-meta:2026-12-16", JSON.stringify({ campanhas: [{ conta: "Conta A", campanha: "Camp|c1", campanha_id: "c1", gasto: 33, cliques: 0, impressoes: 0 }], recebido: 1 }));
  const { f } = metaFalsa();
  const f2 = async (url) => (new URL(url).pathname.endsWith("/insights") ? new Response(JSON.stringify({ error: { message: "limite" } }), { status: 400 }) : f(url));
  const r = await atualizarGasto(env, { agora: AGORA, fetch: f2 });
  assert.equal(r.ok, false); // nenhuma conta leu o gasto
  assert.equal(JSON.parse(env.VISITAS.m.get("gasto-meta:2026-12-16")).campanhas[0].gasto, 33);
});
