// Aba Integrações → Testes: Testar página e evento de teste à Meta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { urlPublica, analisarPagina, testarPagina, testarEvento, htmlTestes } from "../src/rastreio/testes-integracao.js";

function kv() {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); } };
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const URLP = new URL("https://batfy.test/painel/t/testar-pagina");
const form = (o, origem) => new Request(URLP, { method: "POST", body: new URLSearchParams(o), headers: origem ? { origin: origem } : {} });

test("urlPublica: só http(s) público; IP, localhost, porta e usuário ficam de fora", () => {
  assert.ok(urlPublica("https://loja.exemplo/oferta"));
  for (const u of ["http://127.0.0.1/", "http://localhost/", "https://10.0.0.1/", "file:///etc/passwd", "https://a.exemplo:8080/", "https://u:s@a.exemplo/", "http://[::1]/", "nada"]) assert.equal(urlPublica(u), null, u);
});

test("analisarPagina: acha o script deste Batfy, o pixel e os links de checkout", () => {
  const html = `<script src="https://batfy.test/r/v1.js" async></script><script>fbq('init','1')</script>
<a href="https://pay.cakto.com.br/abc">Comprar</a><a href="https://pay.kiwify.com.br/x?a=1&amp;b=2">Outro</a><a href="/sobre">Sobre</a>`;
  const r = analisarPagina(html, "https://batfy.test");
  assert.equal(r.scriptBatfy, "ok"); assert.equal(r.pixel, true); assert.equal(r.nLinksCheckout, 2);
  assert.equal(analisarPagina(`<script src="https://outro.exemplo/r/v1.js"></script>`, "https://batfy.test").scriptBatfy, "outro");
  assert.equal(analisarPagina("<p>nada</p>", "https://batfy.test").scriptBatfy, "falta");
});

test("Testar página: grava o resultado e volta à aba; origem de fora é barrada; endereço ruim não busca nada", async () => {
  const env = { VISITAS: kv() };
  let buscou = 0;
  const buscar = async () => { buscou++; return new Response(`<script src="https://batfy.test/r/v1.js"></script><a href="https://pay.cakto.com.br/zz">x</a>`, { status: 200 }); };
  assert.equal((await testarPagina(form({ url: "https://loja.exemplo" }, "https://mal.exemplo"), env, URLP, "/painel/t", buscar)).status, 403);
  const r = await testarPagina(form({ url: "https://loja.exemplo/oferta" }), env, URLP, "/painel/t", buscar);
  assert.equal(r.status, 303); assert.match(r.headers.get("location"), /aba=testes/);
  const u = JSON.parse(env.VISITAS.m.get("teste:ultimo"));
  assert.equal(u.scriptBatfy, "ok"); assert.equal(u.nLinksCheckout, 1);
  assert.match(htmlTestes(u, { base: "/p", esc, env: {} }), /instalado/);
  await testarPagina(form({ url: "http://127.0.0.1/" }), env, URLP, "/painel/t", buscar);
  assert.equal(buscou, 1); assert.equal(JSON.parse(env.VISITAS.m.get("teste:ultimo")).ok, false);
});

test("evento de teste: exige pixel/token e código TEST; manda com o código e mostra o que a Meta recebeu", async () => {
  const env = { VISITAS: kv() };
  await testarEvento(form({ codigo: "TEST123" }), env, URLP, "/p", async () => ({ ok: true, recebidos: 1 }));
  assert.match(JSON.parse(env.VISITAS.m.get("teste:ultimo")).erro, /PIXEL_ID/);
  env.PIXEL_ID = "1"; env.META_TOKEN = "x";
  await testarEvento(form({ codigo: "abc" }), env, URLP, "/p", async () => ({ ok: true, recebidos: 1 }));
  assert.match(JSON.parse(env.VISITAS.m.get("teste:ultimo")).erro, /inválido/);
  let mandado = null;
  await testarEvento(form({ codigo: "TEST123" }), env, URLP, "/p", async (_e, ev, cod) => { mandado = { ev, cod }; return { ok: true, recebidos: 1 }; });
  assert.equal(mandado.cod, "TEST123"); assert.equal(mandado.ev.event_name, "PageView");
  const u = JSON.parse(env.VISITAS.m.get("teste:ultimo"));
  assert.match(htmlTestes(u, { base: "/p", esc, env }), /A Meta recebeu/);
});
