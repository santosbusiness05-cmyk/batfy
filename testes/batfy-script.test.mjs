// Script de rastreio /r/v1.js: servidor (/r/e) e o próprio script num navegador simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { SCRIPT_V1, receberEventoDaPagina, servirScript } from "../src/rastreio/script.js";

function kv() {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } };
}
const VID = "a".repeat(32);
const evento = (env, corpo, ua = "Mozilla/5.0 (iPhone)") => receberEventoDaPagina(new Request("https://batfy.test/r/e", { method: "POST", body: JSON.stringify(corpo), headers: { "user-agent": ua, "cf-connecting-ip": "1.2.3.4" } }), env);
const contador = (env, sufixo) => { for (const [k, v] of env.VISITAS.m) if (k.startsWith("cont:") && k.endsWith(`:${sufixo}`)) return Number(v); return 0; };

test("/r/e: visita gravada com UTMs, IP e UA; pessoa conta 1 vez por dia; checkout conta; anúncio também", async () => {
  const env = { VISITAS: kv() };
  const r = await evento(env, { v: VID, e: "pageview", u: "https://loja.com/?utm_content=video_1|9", utm: { utm_source: "FB", utm_content: "video_1|9" }, fbp: "fb.1.1.2", fbc: "" });
  assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const v = JSON.parse(env.VISITAS.m.get(`v:${VID}`));
  assert.equal(v.utms.utm_content, "video_1|9"); assert.equal(v.ip, "1.2.3.4"); assert.match(v.ua, /iPhone/); assert.equal(v.fbp, "fb.1.1.2"); assert.ok(v.ts);
  await evento(env, { v: VID, e: "pageview", utm: {} }); // recarregou: não conta de novo e mantém as UTMs
  assert.equal(contador(env, "pessoas"), 1);
  assert.equal(JSON.parse(env.VISITAS.m.get(`v:${VID}`)).utms.utm_content, "video_1|9");
  await evento(env, { v: VID, e: "checkout", utm: {} });
  assert.equal(contador(env, "checkout"), 1);
  assert.equal(contador(env, "ad|video_1_9|pessoas"), 1);
});

test("/r/e: robô e corpo inválido não gravam nada", async () => {
  const env = { VISITAS: kv() };
  assert.equal((await evento(env, { v: VID, e: "pageview" }, "facebookexternalhit/1.1")).status, 204);
  assert.equal((await evento(env, { v: "curto", e: "pageview" })).status, 400);
  assert.equal((await evento(env, { v: VID, e: "outro" })).status, 400);
  assert.equal(env.VISITAS.m.size, 0);
});

test("/r/v1.js é servido como JavaScript com CORS", async () => {
  const r = await servirScript();
  assert.match(r.headers.get("content-type"), /javascript/); assert.equal(r.headers.get("access-control-allow-origin"), "*");
});

// ---------- navegador simulado ----------
function navegador(url, links) {
  const cookies = {}, store = new Map(), beacons = [], ouvintes = {};
  const anchors = links.map((href) => ({ href, attrs: {}, hasAttribute(n) { return n in this.attrs; }, matches: () => true }));
  const documento = {
    currentScript: { src: "https://batfy.test/r/v1.js" }, readyState: "complete", referrer: "",
    get cookie() { return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(t) { const [par] = t.split(";"); const i = par.indexOf("="); cookies[par.slice(0, i)] = par.slice(i + 1); },
    querySelectorAll: () => anchors, addEventListener: (ev, fn) => { ouvintes[ev] = fn; }, documentElement: {},
  };
  const janela = {
    document: documento, location: new URL(url), URL, URLSearchParams, Blob, Uint8Array, JSON, Math, Date, RegExp, Array, encodeURIComponent, decodeURIComponent,
    crypto: globalThis.crypto, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    navigator: { sendBeacon: (u, b) => { beacons.push({ u, b }); return true; } }, fetch: () => {},
  };
  janela.window = janela;
  vm.runInNewContext(SCRIPT_V1, janela);
  return { janela, anchors, beacons, cookies, ouvintes };
}

test("script: cria o visitante, avisa a visita e põe sck + UTMs no link do checkout (outros links não)", async () => {
  const b = navegador("https://loja.com/oferta?utm_source=FB&utm_campaign=C1|123&utm_content=video|9&fbclid=XYZ", ["https://pay.cakto.com.br/abc123", "https://instagram.com/loja"]);
  const vid = b.janela.batfy.vid;
  assert.match(vid, /^[a-f0-9]{32}$/);
  const u = new URL(b.anchors[0].href);
  assert.equal(u.searchParams.get("sck"), `bc_${vid}`);
  assert.equal(u.searchParams.get("utm_campaign"), "C1|123");
  assert.equal(b.anchors[1].href, "https://instagram.com/loja");
  assert.equal(b.beacons.length, 1); assert.equal(b.beacons[0].u, "https://batfy.test/r/e");
  const corpo = JSON.parse(await b.beacons[0].b.text());
  assert.equal(corpo.e, "pageview"); assert.equal(corpo.v, vid); assert.match(corpo.fbc, /\.XYZ$/);
  assert.match(b.cookies.bf_vid, /^[a-f0-9]{32}$/);
});

test("ponta a ponta: visita pelo script → venda da Cakto com o sck → casa com a visita e a Compra leva fbp/IP/UTMs", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { RastreioDB, banco } = await import("../src/rastreio/objeto.js");
  const { receberWebhook } = await import("../src/rastreio/webhooks.js");
  const util = await import("../src/util.js");
  const sqlite = new DatabaseSync(":memory:");
  const objeto = new RastreioDB({ storage: { sql: { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) } } });
  const enviados = [];
  const env = { META_TOKEN: "x", PIXEL_ID: "1", VISITAS: kv(), RASTREIO: { idFromName: () => "p", get: () => ({ fetch: (u, i) => objeto.fetch(new Request(u, i)) }) } };
  const u = { lerVisita: util.lerVisita, capi: async (_e, ev) => { enviados.push(ev); return true; } };
  await evento(env, { v: VID, e: "pageview", u: "https://loja.com/oferta", utm: { utm_source: "FB", utm_campaign: "C1|123", utm_content: "AD|9" }, fbp: "fb.1.1.77", fbc: "fb.1.1.ABC" });
  const w = await banco(env, "webhook-criar", { nome: "Cakto", plataforma: "cakto", tokenPlataforma: "seg" });
  await banco(env, "webhook-compra", { id: w.id, ligado: true });
  const url = new URL(`https://batfy.test/wh/${w.id}`);
  const corpo = { secret: "seg", event: "purchase_approved", data: { id: "c9", amount: 97, sck: `bc_${VID}`, customer: { name: "Bia", email: "b@c.com" }, product: { id: "p", name: "Curso" }, createdAt: "2026-12-16T22:00:00Z" } };
  assert.equal((await receberWebhook(new Request(url, { method: "POST", body: JSON.stringify(corpo) }), env, url, u)).status, 200);
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.visita_id, VID); assert.equal(p.atribuicao.utm_campaign, "C1|123");
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].user_data.fbp, "fb.1.1.77"); assert.equal(enviados[0].user_data.client_ip_address, "1.2.3.4");
  assert.equal(enviados[0].action_source, "website"); assert.equal(enviados[0].event_source_url, "https://loja.com/oferta"); assert.equal(enviados[0].custom_data.utm_content, "AD|9");
});

test("funil de anúncio só conta visita da Meta; utm_content de outra fonte fica fora", async () => {
  const env = { VISITAS: kv() };
  await evento(env, { v: "b".repeat(32), e: "pageview", utm: { utm_source: "google", utm_content: "G1" } });
  await evento(env, { v: "c".repeat(32), e: "pageview", utm: { utm_source: "FB", utm_content: "M1" } });
  const chaves = [...env.VISITAS.m.keys()].filter((k) => k.includes("ad|"));
  assert.ok(chaves.some((k) => k.includes("ad|M1|")));
  assert.ok(!chaves.some((k) => k.includes("ad|G1|")));
});

// ---------- 17/12: eventos do pixel (Lead, AddToCart, InitiateCheckout) e casamento pelo formulário ----------
import { montarScript, mandarAMeta } from "../src/rastreio/script.js";
function el(texto, { href, sel = [], botao = true } = {}) {
  const e = { innerText: texto, textContent: texto, href, closest(q) { if (q === "a[href]") return href ? e : null; if (sel.some((s) => q.includes(s))) return e; if (botao && /button|role|input/.test(q)) return e; return null; } };
  return e;
}
function navegadorCom(cfg, url = "https://loja.com/") {
  const b = navegador(url, []);
  const janela = { ...b.janela, __batfy: undefined };
  const ouvintes = {};
  janela.document = { ...b.janela.document, addEventListener: (ev, fn) => { ouvintes[ev] = fn; } };
  janela.window = janela;
  const beacons = [];
  janela.navigator = { sendBeacon: (u, bl) => { beacons.push(bl); return true; } };
  vm.runInNewContext(montarScript(cfg, ""), janela);
  const ultimos = async () => Promise.all(beacons.map(async (x) => JSON.parse(await x.text())));
  return { janela, ouvintes, ultimos };
}

test("script: regra de texto manda AddToCart, regra CSS manda InitiateCheckout, formulário manda Lead com e-mail e telefone", async () => {
  const cfg = { eventos: { pageview: true, lead: true, addtocart: true, ic: true }, navegador: false, regras: { addtocart: [{ tipo: "texto", valor: "adicionar" }], ic: [{ tipo: "css", valor: ".comprar" }] }, compra: { pendentes: false, ip: "visita" } };
  const b = navegadorCom(cfg);
  b.ouvintes.click({ target: el("Adicionar ao carrinho") });
  b.ouvintes.click({ target: el("Finalizar", { sel: [".comprar"] }) });
  b.ouvintes.click({ target: el("Saiba mais") });
  b.ouvintes.click({ target: el("seção inteira com o botão Adicionar dentro", { botao: false }) }); // clique fora de botão não conta
  const form = { querySelectorAll: () => [{ type: "email", name: "email", value: " Ana@Ex.com " }, { type: "tel", name: "whats", value: "(11) 98888-7777" }, { type: "text", name: "nome", value: "Ana" }, { type: "text", name: "hotel", value: "Ibis" }, { type: "hidden", name: "email2", value: "x@y.com" }] };
  b.ouvintes.submit({ target: form });
  const ev = (await b.ultimos()).map((x) => x.e);
  assert.deepEqual(ev, ["pageview", "addtocart", "checkout", "lead"]);
  const lead = (await b.ultimos())[3];
  assert.equal(lead.em, "Ana@Ex.com"); assert.equal(lead.ph, "(11) 98888-7777"); assert.match(lead.id, /^lead-[a-f0-9]{12}$/);
});

test("/r/e Lead: guarda só o hash, conta o lead e deixa a venda sem sck casar pelo e-mail", async () => {
  const env = { VISITAS: kv() };
  await evento(env, { v: VID, e: "pageview", u: "https://loja.com/", utm: { utm_source: "FB", utm_campaign: "C9|9" } });
  await evento(env, { v: VID, e: "lead", id: "lead-0123456789ab", em: "Ana@Ex.com", ph: "(11) 98888-7777", utm: {} });
  const v = JSON.parse(env.VISITAS.m.get(`v:${VID}`));
  assert.match(v.em, /^[a-f0-9]{64}$/); assert.ok(!JSON.stringify(v).includes("Ana@"));
  assert.equal(contador(env, "lead"), 1);
  assert.equal(env.VISITAS.m.get(`lead:em:${v.em}`), VID);
  // venda da Cakto SEM sck, com o mesmo e-mail → casa pelo formulário
  const { DatabaseSync } = await import("node:sqlite");
  const { RastreioDB, banco } = await import("../src/rastreio/objeto.js");
  const { receberWebhook } = await import("../src/rastreio/webhooks.js");
  const util = await import("../src/util.js");
  const sqlite = new DatabaseSync(":memory:");
  const objeto = new RastreioDB({ storage: { sql: { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) } } });
  env.RASTREIO = { idFromName: () => "p", get: () => ({ fetch: (u, i) => objeto.fetch(new Request(u, i)) }) };
  const w = await banco(env, "webhook-criar", { nome: "Cakto", plataforma: "cakto", tokenPlataforma: "seg" });
  const url = new URL(`https://batfy.test/wh/${w.id}`);
  const corpo = { secret: "seg", event: "purchase_approved", data: { id: "c-lead", amount: 97, customer: { name: "Ana", email: "ana@ex.com" }, product: { id: "p", name: "Curso" }, createdAt: "2026-12-17T01:00:00Z" } };
  assert.equal((await receberWebhook(new Request(url, { method: "POST", body: JSON.stringify(corpo) }), env, url, { lerVisita: util.lerVisita, capi: async () => true })).status, 200);
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.casou_por, "lead"); assert.equal(p.visita_id, VID); assert.equal(p.atribuicao.utm_campaign, "C9|9");
});

test("API de Conversões: mesmo id do navegador, external_id em hash, evento desligado não vai, IP some com 'nenhum'", async () => {
  const env = { VISITAS: kv(), META_TOKEN: "t", PIXEL_ID: "1" };
  const visita = { ua: "UA", fbp: "fb.1.1.2", ip: "1.2.3.4", url: "https://loja.com/", utms: { utm_campaign: "C1" }, em: "e".repeat(64) };
  const mandados = [];
  const enviar = async (_e, ev) => { mandados.push(ev); return true; };
  await mandarAMeta(env, { v: VID, e: "lead", id: "lead-0123456789ab" }, visita, enviar);
  assert.equal(mandados[0].event_name, "Lead"); assert.equal(mandados[0].event_id, "lead-0123456789ab");
  assert.match(mandados[0].user_data.external_id[0], /^[a-f0-9]{64}$/); assert.equal(mandados[0].user_data.client_ip_address, "1.2.3.4");
  assert.deepEqual(mandados[0].user_data.em, ["e".repeat(64)]); assert.equal(mandados[0].custom_data.utm_campaign, "C1");
  assert.equal(await mandarAMeta(env, { v: VID, e: "addtocart", id: "addtocart-0123456789ab" }, visita, enviar), false); // AddToCart desligado no padrão
  await env.VISITAS.put("pixel:config", JSON.stringify({ eventos: { ic: true }, compra: { ip: "nenhum" } }));
  await mandarAMeta(env, { v: VID, e: "checkout", id: "checkout-0123456789ab" }, visita, enviar);
  assert.equal(mandados[1].event_name, "InitiateCheckout"); assert.equal(mandados[1].user_data.client_ip_address, undefined);
  assert.equal(await mandarAMeta({ VISITAS: kv() }, { v: VID, e: "lead" }, visita, enviar), false); // sem pixel/token
});

test("aba Pixel: Salvar grava a configuração, o script e a tela passam a usá-la; origem de fora é barrada", async () => {
  const { salvarConfig, lerConfig } = await import("../src/rastreio/pixel.js");
  const env = { VISITAS: kv() };
  const form = new URLSearchParams({ pageview: "1", lead: "1", addtocart: "1", pendentes: "1", ip: "nenhum", regras_addtocart: "texto: Adicionar\nlixo sem tipo\ncss: .carrinho", regras_ic: "" });
  const pedir = (origem) => new Request("https://batfy.test/painel/t/pixel", { method: "POST", body: form, headers: { "content-type": "application/x-www-form-urlencoded", ...(origem ? { origin: origem } : {}) } });
  const fora = await salvarConfig(pedir("https://outro.site"), env, new URL("https://batfy.test/painel/t/pixel"), "/painel/t");
  assert.equal(fora.status, 403); assert.equal(env.VISITAS.m.size, 0);
  const r = await salvarConfig(pedir("https://batfy.test"), env, new URL("https://batfy.test/painel/t/pixel"), "/painel/t");
  assert.equal(r.status, 303); assert.match(r.headers.get("location"), /aba=pixel&ok=1/);
  const c = await lerConfig(env);
  assert.deepEqual(c.eventos, { pageview: true, lead: true, addtocart: true, ic: false });
  assert.deepEqual(c.regras.addtocart, [{ tipo: "texto", valor: "Adicionar" }, { tipo: "css", valor: ".carrinho" }]);
  assert.deepEqual(c.compra, { pendentes: true, ip: "nenhum", valor: "" });
  // formato novo (linhas da UTMify): tipo + valor por linha, detecção automática e palavras-chave, valor do envio
  const f2 = new URLSearchParams([["ic", "1"], ["ic_auto", "0"], ["ic_palavras", "1"], ["valor", "comissao"], ["icr_tipo", "css"], ["icr_valor", ".btn"], ["icr_tipo", "url"], ["icr_valor", "/pagar"], ["atc_tipo", "texto"], ["atc_valor", " "]]);
  const env2 = { VISITAS: kv() };
  await salvarConfig(new Request("https://batfy.test/painel/t/pixel", { method: "POST", body: f2 }), env2, new URL("https://batfy.test/painel/t/pixel"), "/painel/t");
  const c2 = await lerConfig(env2);
  assert.deepEqual(c2.regras.ic, [{ tipo: "css", valor: ".btn" }, { tipo: "url", valor: "/pagar" }]); assert.deepEqual(c2.regras.addtocart, []);
  assert.equal(c2.regras.icAuto, false); assert.equal(c2.regras.icPalavras, true); assert.equal(c2.compra.valor, "comissao");
  const tela = (await import("../src/rastreio/integracoes.js")).htmlIntegracoes({ entradas: { ok: [] }, webhooks: { ok: [] }, uso: { erro: "x" }, gasto: { erro: "x" }, pixelCfg: c2, agora: Date.now() }, { aba: "pixel", base: "/p", host: "h", esc: (x) => String(x), env: { PIXEL_ID: "123456789", META_TOKEN: "t" } });
  assert.match(tela, /data-ig-abrir="ig-pixel"/); assert.match(tela, /Regra de Initiate Checkout/); assert.match(tela, /•••6789/); assert.doesNotMatch(tela, /123456789/);
  assert.match(tela, /value="\/pagar"/);
  assert.doesNotMatch(tela.match(/<template data-px-modelo="atc">[\s\S]*?<\/template>/)[0], /value="—"/, "regra nova nasce vazia");
  const js = await (await servirScript(env)).text();
  assert.match(js, /"addtocart":true/); assert.match(js, /"valor":".carrinho"/);
  const { htmlIntegracoes } = await import("../src/rastreio/integracoes.js");
  assert.equal(typeof htmlIntegracoes, "function");
});

test("aba Pixel: venda pendente manda a Compra uma vez (a aprovação não repete) e IP 'nenhum' não vai", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { RastreioDB, banco } = await import("../src/rastreio/objeto.js");
  const { receberWebhook } = await import("../src/rastreio/webhooks.js");
  const util = await import("../src/util.js");
  const sqlite = new DatabaseSync(":memory:");
  const objeto = new RastreioDB({ storage: { sql: { exec: (q, ...b) => ({ toArray: () => sqlite.prepare(q).all(...b) }) } } });
  const enviados = [];
  const env = { META_TOKEN: "x", PIXEL_ID: "1", VISITAS: kv(), RASTREIO: { idFromName: () => "p", get: () => ({ fetch: (u, i) => objeto.fetch(new Request(u, i)) }) } };
  env.VISITAS.m.set("pixel:config", JSON.stringify({ compra: { pendentes: true, ip: "nenhum" } }));
  const u = { lerVisita: util.lerVisita, capi: async (_e, ev) => { enviados.push(ev); return true; } };
  await evento(env, { v: VID, e: "pageview", u: "https://loja.com/oferta", utm: { utm_source: "FB" }, fbp: "fb.1.1.77" });
  const w = await banco(env, "webhook-criar", { nome: "Cakto", plataforma: "cakto", tokenPlataforma: "seg" });
  await banco(env, "webhook-compra", { id: w.id, ligado: true });
  const url = new URL(`https://batfy.test/wh/${w.id}`);
  const manda = (ev) => receberWebhook(new Request(url, { method: "POST", body: JSON.stringify({ secret: "seg", event: ev, data: { id: "c10", amount: 97, sck: `bc_${VID}`, customer: { name: "Bia", email: "b@c.com" }, product: { id: "p", name: "Curso" }, createdAt: "2026-12-16T22:00:00Z" } }) }), env, url, u);
  assert.equal((await manda("pix_gerado")).status, 200);
  assert.equal(enviados.length, 1); assert.equal(enviados[0].event_name, "Purchase");
  assert.equal(enviados[0].user_data.client_ip_address, undefined); assert.equal(enviados[0].user_data.fbp, "fb.1.1.77");
  assert.equal((await manda("purchase_approved")).status, 200);
  assert.equal(enviados.length, 1, "a aprovação não manda a Compra de novo");
  const [p] = await banco(env, "pedidos", {});
  assert.equal(p.status, "pago"); assert.equal(p.capi_status, "enviado");
  // desligado (padrão): pendente não vai
  env.VISITAS.m.delete("pixel:config");
  const url2 = url;
  await receberWebhook(new Request(url2, { method: "POST", body: JSON.stringify({ secret: "seg", event: "pix_gerado", data: { id: "c11", amount: 97, customer: { email: "x@y.com" }, product: { id: "p", name: "Curso" }, createdAt: "2026-12-16T22:00:00Z" } }) }), env, url2, u);
  assert.equal(enviados.length, 1);
});

test("/r/e público: no máximo 5 Leads por IP por hora; fbp lixo não grava; evento sem navegador vai como system_generated", async () => {
  const env = { VISITAS: kv() };
  for (let i = 0; i < 7; i++) await evento(env, { v: VID, e: "lead", em: `a${i}@x.com` });
  assert.equal([...env.VISITAS.m.keys()].filter((k) => k.startsWith("lead:em:")).length, 5);
  await evento(env, { v: "b".repeat(32), e: "pageview", fbp: "<script>", u: "javascript:alert(1)" });
  const v = JSON.parse(env.VISITAS.m.get(`v:${"b".repeat(32)}`));
  assert.equal(v.fbp, null); assert.equal(v.url, null);
  const { mandarAMeta } = await import("../src/rastreio/script.js");
  let ev = null;
  const envM = { VISITAS: kv(), META_TOKEN: "x", PIXEL_ID: "1" };
  await mandarAMeta(envM, { v: VID, e: "pageview", id: "pageview-aaaaaaaaaaaa" }, { ua: null, url: null }, async (_e, x) => { ev = x; return true; });
  assert.equal(ev.action_source, "system_generated"); assert.equal(ev.event_source_url, undefined);
  await mandarAMeta(envM, { v: VID, e: "pageview", id: "pageview-aaaaaaaaaaaa", u: "https://loja.com/p" }, { ua: "Mozilla" }, async (_e, x) => { ev = x; return true; });
  assert.equal(ev.action_source, "website"); assert.equal(ev.event_source_url, "https://loja.com/p");
});
