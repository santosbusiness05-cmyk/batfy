// "Entrar com Facebook": cliente → central → Facebook → central → cliente, com a Meta simulada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { comecarFacebook, voltaDoFacebook, rotaConector, voltaPermitida, urlDoCentral } from "../src/rastreio/conector-meta.js";
import { lerPerfis, htmlConexaoMeta } from "../src/rastreio/conexao-meta.js";

function kv() {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } };
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TOKEN = "EAAL" + "z".repeat(60) + "f00d";
const local = (r) => r.headers.get("location") || "";
const biscoito = (r) => (r.headers.get("set-cookie") || "").split(";")[0];
const com = (u, cookie) => new Request(u, { headers: { cookie } });
const APP = { META_APP_ID: "123456", META_APP_SECRET: "segredo-do-app" };

// Meta simulada: troca de código, troca por token longo, me e contas.
function metaFalsa(registro = []) {
  return async (u, init) => {
    registro.push(String(u));
    const x = new URL(u);
    if (x.pathname.endsWith("/oauth/access_token") && x.searchParams.get("code")) return Response.json({ access_token: "curto" + "a".repeat(30), expires_in: 3600 });
    if (x.pathname.endsWith("/oauth/access_token") && x.searchParams.get("grant_type") === "fb_exchange_token") return Response.json({ access_token: TOKEN, expires_in: 5184000 });
    if (x.pathname.endsWith("/me/adaccounts")) return Response.json({ data: [{ account_id: "777", name: "Conta Loja", account_status: 1, business: { id: "5", name: "BM Loja" } }] });
    if (x.pathname.endsWith("/me")) return Response.json({ id: "fb42", name: "Fulano" });
    return Response.json({ error: { message: "?" } }, { status: 400 });
  };
}

test("fluxo completo num Batfy que é o próprio central: botão → Facebook → volta → perfil via Facebook", async () => {
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ...APP };
  const origem = "https://batfy.exemplo";
  const r1 = await comecarFacebook(new Request(`${origem}/painel/tok/meta-facebook`, { method: "POST" }), env, new URL(`${origem}/painel/tok/meta-facebook`), "/painel/tok");
  const inicio = new URL(local(r1), origem);
  const ck = biscoito(r1);
  assert.match(r1.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Lax/);
  assert.equal(inicio.pathname, "/conector/meta/inicio");
  assert.equal(inicio.searchParams.get("volta"), `${origem}/meta/volta`);

  const r2 = await rotaConector(new Request(inicio), env, inicio);
  const fb = new URL(local(r2));
  assert.equal(fb.host, "www.facebook.com");
  assert.equal(fb.searchParams.get("client_id"), "123456");
  assert.equal(fb.searchParams.get("redirect_uri"), `${origem}/conector/meta/volta`);
  assert.match(fb.searchParams.get("scope"), /ads_read/);
  assert.ok(!local(r2).includes("segredo-do-app"), "segredo do app nunca vai ao navegador");

  const registro = [];
  const vf = new URL(`${origem}/conector/meta/volta?code=abc&state=${encodeURIComponent(fb.searchParams.get("state"))}`);
  const r3 = await rotaConector(new Request(vf), env, vf, { fetch: metaFalsa(registro) });
  const volta = new URL(local(r3));
  assert.equal(volta.pathname, "/meta/volta");
  assert.ok(!local(r3).includes(TOKEN), "token não passa pela URL");
  assert.ok(volta.searchParams.get("codigo"));

  // cliente busca o token no central (aqui o mesmo worker) e cria o perfil
  const meta = metaFalsa();
  const buscar = async (u, init) => (String(u).includes("/conector/meta/pegar") ? rotaConector(new Request(u, init), env, new URL(u)) : meta(u, init));
  const semCookie = await voltaDoFacebook(new Request(volta), env, volta, { fetch: buscar });
  assert.equal(semCookie.status, 400, "sem o cookie do navegador que começou: nada");
  assert.ok(!(semCookie.headers.get("location") || "").includes("tok"), "nunca revela o token do painel");
  const r4 = await voltaDoFacebook(com(volta, ck), env, volta, { fetch: buscar });
  assert.match(local(r4), /^\/painel\/tok\/entradas\?aba=anuncios&meta=conectado$/);
  const [p] = await lerPerfis(env);
  assert.equal(p.via, "facebook"); assert.equal(p.token, TOKEN); assert.equal(p.nome, "Fulano"); assert.equal(p.contas[0].id, "777");
  assert.ok(p.expira > Date.now() + 59 * 86400000);

  // código de entrega é de uso único; estado também
  const r5 = await voltaDoFacebook(com(volta, ck), env, volta, { fetch: buscar });
  assert.equal(r5.status, 400);
});

test("entrar de novo com o mesmo Facebook só troca o token (reconectar), não duplica o perfil", async () => {
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ...APP };
  const o = "https://b.exemplo";
  for (let i = 0; i < 2; i++) {
    const r0 = await comecarFacebook(new Request(`${o}/x`, { method: "POST" }), env, new URL(`${o}/x`), "/p");
    const a = new URL(local(r0), o);
    const fb = new URL(local(await rotaConector(new Request(a), env, a)));
    const vf = new URL(`${o}/conector/meta/volta?code=c&state=${encodeURIComponent(fb.searchParams.get("state"))}`);
    const v = new URL(local(await rotaConector(new Request(vf), env, vf, { fetch: metaFalsa() })));
    const meta = metaFalsa();
    await voltaDoFacebook(com(v, biscoito(r0)), env, v, { fetch: async (u, init) => (String(u).includes("/pegar") ? rotaConector(new Request(u, init), env, new URL(u)) : meta(u, init)) });
  }
  assert.equal((await lerPerfis(env)).length, 1);
});

test("central recusa volta para endereço que não conhece, http de fora e caminho diferente", () => {
  const env = { CONECTOR_DESTINOS: "cliente.exemplo, outro.exemplo" };
  const c = "https://central.exemplo";
  assert.equal(voltaPermitida(env, c, "https://central.exemplo/meta/volta"), true);
  assert.equal(voltaPermitida(env, c, "https://cliente.exemplo/meta/volta"), true);
  assert.equal(voltaPermitida(env, c, "https://golpe.exemplo/meta/volta"), false);
  assert.equal(voltaPermitida(env, c, "http://cliente.exemplo/meta/volta"), false);
  assert.equal(voltaPermitida(env, c, "https://cliente.exemplo/outra"), false);
  assert.equal(voltaPermitida(env, c, "https://cliente.exemplo/meta/volta?x=1"), false);
});

test("sem app nem CONECTOR_URL o botão não aparece e o começo avisa; com CONECTOR_URL usa o central", async () => {
  assert.equal(urlDoCentral({}, "https://a.exemplo"), null);
  assert.equal(urlDoCentral({ CONECTOR_URL: "https://central.exemplo/" }, "https://a.exemplo"), "https://central.exemplo");
  assert.equal(urlDoCentral({ CONECTOR_URL: "http://central.exemplo" }, "https://a.exemplo"), null);
  const env = { VISITAS: kv() };
  const r = await comecarFacebook(new Request("https://a.exemplo/x", { method: "POST" }), env, new URL("https://a.exemplo/x"), "/p");
  assert.match(decodeURIComponent(local(r)), /não está configurado/);
  const r2 = await comecarFacebook(new Request("https://a.exemplo/x", { method: "POST" }), { VISITAS: kv(), CONECTOR_URL: "https://central.exemplo" }, new URL("https://a.exemplo/x"), "/p");
  assert.match(local(r2), /^https:\/\/central\.exemplo\/conector\/meta\/inicio\?/);
  assert.equal((await rotaConector(new Request("https://a.exemplo/conector/meta/inicio"), {}, new URL("https://a.exemplo/conector/meta/inicio"))).status, 404, "Batfy sem app não é central");
});

test("cancelar no Facebook volta com aviso; pegar com código inventado = 404", async () => {
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ...APP };
  const o = "https://b.exemplo";
  const r0 = await comecarFacebook(new Request(`${o}/x`, { method: "POST" }), env, new URL(`${o}/x`), "/p");
  const a = new URL(local(r0), o);
  const fb = new URL(local(await rotaConector(new Request(a), env, a)));
  const vf = new URL(`${o}/conector/meta/volta?error=access_denied&error_reason=user_denied&state=${encodeURIComponent(fb.searchParams.get("state"))}`);
  const v = new URL(local(await rotaConector(new Request(vf), env, vf)));
  assert.equal(v.searchParams.get("erro"), "cancelado");
  assert.match(decodeURIComponent(local(await voltaDoFacebook(com(v, biscoito(r0)), env, v))), /cancelada/);
  // state adulterado ou de outro app não abre
  const ruim = new URL(`${o}/conector/meta/volta?code=x&state=${encodeURIComponent(fb.searchParams.get("state").replace(/.$/, "0"))}`);
  assert.equal((await rotaConector(new Request(ruim), env, ruim)).status, 400);
  assert.equal(env.VISITAS.m.size, 0, "começo e volta no central não gravam nada além do código");
  const pegar = await rotaConector(new Request(`${o}/conector/meta/pegar`, { method: "POST", body: JSON.stringify({ codigo: "f".repeat(48) }) }), env, new URL(`${o}/conector/meta/pegar`));
  assert.equal(pegar.status, 404);
});

test("tela: botão Entrar com Facebook quando há conector; perfil do Facebook mostra validade e aviso perto de vencer", () => {
  const agora = Date.parse("2026-12-17T12:00:00Z");
  const perfis = [{ id: "a", token: TOKEN, nome: "Fulano", via: "facebook", expira: agora + 3 * 86400000, contas: [], ligadas: null }];
  const h = htmlConexaoMeta(perfis, { esc, base: "/p", facebook: true, agora });
  assert.match(h, /Entrar com Facebook/);
  assert.match(h, /action="\/p\/meta-facebook"/);
  assert.match(h, /vence em 20\/12\/2026/);
  assert.ok(!h.includes(TOKEN.slice(0, 20)));
  assert.doesNotMatch(htmlConexaoMeta([], { esc, base: "/p" }), /Entrar com Facebook/);
});
