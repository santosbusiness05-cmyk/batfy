// Conectar a Meta pela tela: vários perfis (um token por BM), contas por perfil com interruptor, pixel cadastrado na tela.
import { test } from "node:test";
import assert from "node:assert/strict";
import { comMeta, salvarConexaoMeta, lerPerfis, lerPixel, salvarPixelDoForm, htmlConexaoMeta } from "../src/rastreio/conexao-meta.js";
import { lerDaMeta } from "../src/rastreio/leitor-meta.js";

function kv() {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } };
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const T1 = "EAAB" + "x".repeat(40) + "Zk9q", T2 = "EAAB" + "y".repeat(40) + "Wq2r";
const CONTAS = { [T1]: [{ account_id: "111", name: "Conta A", account_status: 1, business: { id: "1", name: "BM Um" } }, { account_id: "222", name: "Conta <B>", account_status: 2 }],
  [T2]: [{ account_id: "333", name: "Conta C", account_status: 1, business: { id: "2", name: "BM Dois" } }] };
const tokenDe = (u) => new URL(u).searchParams.get("access_token");
const meta = async (u) => {
  if (u.includes("/me/adaccounts")) return Response.json({ data: CONTAS[tokenDe(u)] || [] });
  if (u.includes("/me?")) return Response.json({ id: "9", name: tokenDe(u) === T1 ? "BM Um Sistema" : "BM Dois Sistema" });
  return Response.json({ error: { message: "?" } }, { status: 400 });
};
const url = new URL("https://x.test/painel/t/meta-conexao");
const req = (pares, h = {}) => { const b = new URLSearchParams(); for (const [k, v] of pares) b.append(k, v); return new Request(url, { method: "POST", body: b, headers: h }); };
const local = (r) => decodeURIComponent(r.headers.get("location") || "");
const add = (env, token) => salvarConexaoMeta(req([["acao", "adicionar"], ["token", token]]), env, url, "/p", { fetch: meta });

test("adicionar dois perfis: cada um com suas contas e BM; token repetido barrado; comMeta monta um token por conta", async () => {
  const env = { VISITAS: kv() };
  assert.match(local(await add(env, T1)), /meta=conectado/);
  assert.match(local(await add(env, T2)), /meta=conectado/);
  assert.match(local(await add(env, T1)), /já está conectado/);
  const perfis = await lerPerfis(env);
  assert.equal(perfis.length, 2); assert.equal(perfis[0].nome, "BM Um Sistema"); assert.equal(perfis[0].contas[0].bm, "BM Um"); assert.equal(perfis[0].contas[1].bm, "");
  const e = await comMeta(env);
  assert.equal(e.META_PERFIS.length, 2); assert.equal(e.META_ADS_TOKEN, T1);
  assert.deepEqual(e.META_TOKEN_POR_CONTA, { 111: T1, 222: T1, 333: T2 });
  assert.equal((await lerPerfis(e)).length, 2, "o painel recebe o env já trocado e não inventa o perfil do servidor");
  assert.equal((await comMeta(e)).META_PERFIS.length, 2);
});

test("token com cara errada ou recusado não entra; outra origem = 403", async () => {
  const env = { VISITAS: kv() };
  assert.match(local(await salvarConexaoMeta(req([["acao", "adicionar"], ["token", "abc"]]), env, url, "/p", { fetch: () => assert.fail("chamou a Meta") })), /não parece um token/);
  const r = await salvarConexaoMeta(req([["acao", "adicionar"], ["token", T1]]), env, url, "/p", { fetch: async () => Response.json({ error: { message: "Invalid OAuth access token" } }, { status: 400 }) });
  assert.match(local(r), /recusou o token: Invalid OAuth/);
  assert.equal((await lerPerfis(env)).length, 0);
  assert.equal((await salvarConexaoMeta(req([["acao", "adicionar"], ["token", T1]], { origin: "https://mal.test" }), env, url, "/p")).status, 403);
});

test("contas por perfil: liga algumas, todas, nenhuma (perfil desligado); JSON para o interruptor; remover perfil", async () => {
  const env = { VISITAS: kv() };
  await add(env, T1); await add(env, T2);
  const [p1, p2] = await lerPerfis(env);
  const r = await salvarConexaoMeta(req([["acao", "contas"], ["perfil", p1.id], ["conta", "222"], ["conta", "333"]], { accept: "application/json" }), env, url, "/p");
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual((await lerPerfis(env))[0].ligadas, ["222"], "conta de outro perfil ignorada");
  await salvarConexaoMeta(req([["acao", "contas"], ["perfil", p2.id]]), env, url, "/p");
  let e = await comMeta(env);
  assert.equal(e.META_PERFIS.length, 1, "perfil sem conta ligada não é lido"); assert.deepEqual(e.META_PERFIS[0].contas, ["222"]);
  await salvarConexaoMeta(req([["acao", "contas"], ["perfil", p1.id], ["todas", "1"]]), env, url, "/p");
  assert.equal((await lerPerfis(env))[0].ligadas, null);
  await salvarConexaoMeta(req([["acao", "remover"], ["perfil", p1.id]]), env, url, "/p");
  e = await comMeta(env);
  assert.equal((await lerPerfis(env)).length, 1); assert.equal(e.META_PERFIS.length, 0); assert.equal(e.META_ADS_TOKEN, undefined);
});

test("token do servidor aparece como perfil (não removível, não vai para o KV); sem perfis na tela, nada muda", async () => {
  const env = { VISITAS: kv(), META_ADS_TOKEN: "segredo-do-servidor-123456" };
  assert.equal(await comMeta(env), env);
  const [srv] = await lerPerfis(env);
  assert.equal(srv.id, "servidor");
  assert.match(local(await salvarConexaoMeta(req([["acao", "remover"], ["perfil", "servidor"]]), env, url, "/p")), /está no servidor/);
  await add(env, T1);
  assert.doesNotMatch(env.VISITAS.m.get("meta:perfis"), /segredo-do-servidor/);
  assert.equal((await comMeta(env)).META_PERFIS.length, 2);
});

test("leitor: lê cada perfil com o próprio token; perfil que falha não derruba o outro e mantém as contas dele", async () => {
  const usados = [];
  const f = async (u) => {
    const t = tokenDe(u); usados.push(`${t === T1 ? "T1" : "T2"} ${new URL(u).pathname.split("/").slice(2).join("/")}`);
    if (t === T2) return Response.json({ error: { message: "token expirou" } }, { status: 400 });
    if (u.includes("/me/adaccounts")) return Response.json({ data: CONTAS[T1] });
    return Response.json({ data: [] });
  };
  const env = { META_PERFIS: [{ token: T1, contas: ["111"], conhecidas: [] }, { token: T2, contas: null, conhecidas: [{ id: "333", nome: "Conta C" }] }] };
  const lido = await lerDaMeta(env, { agora: Date.parse("2026-12-17T15:00:00Z"), fetch: f });
  assert.equal(lido.resumo.contas, 1);
  assert.ok(usados.includes("T1 act_111/insights")); assert.ok(!usados.some((x) => x.includes("act_222")));
  assert.ok(lido.falhas.gasto.some((x) => x.id === "333")); assert.ok(lido.falhas.estrutura.some((x) => x.id === "333"));
  assert.match(lido.resumo.avisos.join(" "), /token expirou/);
});

test("pixel pela tela: confere na Meta, guarda, vira PIXEL_ID/META_TOKEN; ID vazio mantém; remover", async () => {
  const env = { VISITAS: kv() };
  const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
  const ok = async (u) => (u.includes("/987654321?") ? Response.json({ id: "987654321", name: "Px" }) : Response.json({ error: { message: "pixel não existe" } }, { status: 400 }));
  assert.match(await salvarPixelDoForm(form({ pixel_id: "abc", pixel_token: T1 }), env, ok), /só números/);
  assert.match(await salvarPixelDoForm(form({ pixel_id: "111111111", pixel_token: T1 }), env, ok), /recusou o pixel/);
  assert.equal(await salvarPixelDoForm(form({ pixel_nome: "Principal", pixel_id: "987654321", pixel_token: T1 }), env, ok), null);
  assert.equal((await comMeta(env)).PIXEL_ID, "987654321"); assert.equal((await comMeta(env)).META_TOKEN, T1);
  assert.equal(await salvarPixelDoForm(form({ pixel_nome: "Novo nome", pixel_id: "", pixel_token: "" }), env, () => assert.fail("chamou a Meta")), null);
  assert.equal((await lerPixel(env)).nome, "Novo nome"); assert.equal((await lerPixel(env)).pixelId, "987654321");
  await salvarConexaoMeta(req([["acao", "pixel-remover"]]), env, url, "/p");
  assert.equal(await lerPixel(env), null);
});

test("tela: perfis, contas por BM, nunca o token inteiro; nome escapado", async () => {
  const env = { VISITAS: kv() };
  await add(env, T1); await add(env, T2);
  const html = htmlConexaoMeta(await lerPerfis(env), { esc, base: "/p", msg: "conectado" });
  assert.doesNotMatch(html, new RegExp(T1)); assert.match(html, /•••Zk9q/); assert.match(html, /•••Wq2r/);
  assert.match(html, /Adicionar perfil/); assert.match(html, /Ativar todas/); assert.match(html, />BM Um</); assert.match(html, /Sem BM/);
  assert.match(html, /Conta &#60;B&#62;/); assert.doesNotMatch(html, /Conta <B>/);
  assert.match(htmlConexaoMeta([], { esc, base: "/p" }), /Nenhum perfil conectado/);
});
