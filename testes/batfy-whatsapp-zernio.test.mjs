// WhatsApp em um clique pelo Zernio: central e cliente, com o Zernio simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rotaConectorZernio, acaoWhatsapp, voltaDoWhatsapp, receberEventoWhatsapp, compraPeloWhatsapp, chaveDoTelefone, lerConexaoWhatsapp, lerNumerosWhatsapp, centralDoWhatsapp } from "../src/rastreio/whatsapp-zernio.js";

function kv() {
  const m = new Map();
  return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } };
}
const enc = new TextEncoder();
async function hmac(s, t) {
  const k = await crypto.subtle.importKey("raw", enc.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const CONTA = "a".repeat(24), PERFIL = "b".repeat(24);
const SEG = "segredo-do-cliente-123456";

// Zernio simulado: um perfil por nome, conta de WhatsApp aparece depois do "cadastro", webhook, conversões.
function zernioFalso() {
  const z = { perfis: [{ _id: "c".repeat(24), name: "BatChat · loja · 1" }], contas: [], webhooks: [], conversoes: [], chamadas: [], recusar: false };
  z.fetch = async (u, init = {}) => {
    const x = new URL(u), corpo = init.body ? JSON.parse(init.body) : null, m = init.method || "GET";
    z.chamadas.push(`${m} ${x.pathname}${x.search}`);
    assert.match(init.headers.authorization, /^Bearer chave-zernio$/);
    const p = x.pathname.replace(/^\/api\/v1\//, "");
    if (p === "profiles" && m === "GET") return Response.json({ profiles: z.perfis });
    if (p === "profiles" && m === "POST") { const n = { _id: PERFIL, name: corpo.name }; z.perfis.push(n); return Response.json({ profile: n }); }
    if (p === "accounts" && m === "GET") return Response.json({ accounts: z.contas.filter((a) => a.profileId === x.searchParams.get("profileId")) });
    if (p === "connect/whatsapp") { z.ultimoConnect = Object.fromEntries(x.searchParams); return Response.json({ authUrl: "https://zernio.com/connect/abc" }); }
    if (p === "webhooks/settings" && m === "GET") return Response.json({ webhooks: z.webhooks });
    if (p === "webhooks/settings" && m === "POST") { z.webhooks.push({ _id: "w1", url: corpo.url, isActive: true, ...corpo }); return Response.json({ webhook: { _id: "w1" } }); }
    if (p === "webhooks/settings" && m === "PUT") { Object.assign(z.webhooks.find((w) => w._id === corpo.webhookId), corpo); return Response.json({ ok: true }); }
    if (p === "whatsapp/conversions") { z.conversoes.push(corpo); return Response.json(z.recusar ? { eventsReceived: 1, eventsFailed: 1, traceId: "t1" } : { eventsReceived: 1, eventsFailed: 0 }); }
    if (p.startsWith("accounts/") && m === "DELETE") { z.contas = []; return Response.json({ ok: true }); }
    return Response.json({ error: "?" }, { status: 404 });
  };
  z.cadastrar = () => z.contas.push({ _id: CONTA, platform: "whatsapp", isActive: true, profileId: PERFIL, username: "5511988887777", displayName: "Loja do Fulano" });
  return z;
}
const form = (pares) => { const b = new URLSearchParams(pares); return { method: "POST", body: b }; };
const local = (r) => r.headers.get("location") || "";
const biscoito = (r) => (r.headers.get("set-cookie") || "").split(";")[0];
const com = (u, cookie) => new Request(u, { headers: { cookie } });
const hashTel = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(chaveDoTelefone(t))))].map((b) => b.toString(16).padStart(2, "0")).join("");

test("chave do telefone: com e sem o 9 casam; formatos diferentes do mesmo número também", () => {
  assert.equal(chaveDoTelefone("+55 11 98888-7777"), chaveDoTelefone("551188887777"));
  assert.equal(chaveDoTelefone("(11) 98888-7777"), chaveDoTelefone("5511988887777"));
  assert.notEqual(chaveDoTelefone("11988887777"), chaveDoTelefone("21988887777"));
  assert.equal(chaveDoTelefone(""), null);
});

test("Batfy com a chave (central de si mesmo): conectar → página da Meta → volta → número conectado e webhook assinado", async () => {
  const z = zernioFalso();
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ZERNIO_API_KEY: "chave-zernio" };
  const o = "https://loja.exemplo";
  const r1 = await acaoWhatsapp(new Request(`${o}/painel/tok/whatsapp`, form({ acao: "conectar", coexistencia: "1" })), env, new URL(`${o}/painel/tok/whatsapp`), "/painel/tok", { fetch: z.fetch });
  assert.equal(local(r1), "https://zernio.com/connect/abc");
  assert.equal(z.ultimoConnect.onboarding, "business_app");
  assert.equal(z.ultimoConnect.profileId, PERFIL);
  assert.match(z.ultimoConnect.redirect_url, /^https:\/\/loja\.exemplo\/whatsapp\/volta\/[a-f0-9]{48}$/);
  assert.ok(z.perfis.some((p) => p.name === "Batfy · loja.exemplo"), "perfil com o host do cliente");

  z.cadastrar();
  const volta = new URL(`${z.ultimoConnect.redirect_url}?connected=whatsapp&accountId=${CONTA}&profileId=${PERFIL}`);
  const semCookie = await voltaDoWhatsapp(new Request(volta), env, volta, { fetch: z.fetch });
  assert.equal(semCookie.status, 400); assert.ok(!(semCookie.headers.get("location") || "").includes("tok"));
  const r2 = await voltaDoWhatsapp(com(volta, biscoito(r1)), env, volta, { fetch: z.fetch });
  assert.equal(local(r2), "/painel/tok/entradas?aba=whatsapp&wa=conectado");
  const c = await lerConexaoWhatsapp(env);
  assert.equal(c.accountId, CONTA); assert.equal(c.telefone, "+5511988887777");
  assert.equal(z.webhooks.length, 1);
  assert.equal(z.webhooks[0].url, "https://loja.exemplo/conector/zernio/webhook");
  assert.deepEqual(z.webhooks[0].profileIds, [PERFIL], "webhook filtrado só aos perfis do Batfy");
  // volta repetida (estado de uso único)
  assert.equal((await voltaDoWhatsapp(com(volta, biscoito(r1)), env, volta, { fetch: z.fetch })).status, 400);
});

test("volta com número que não está no perfil deste Batfy não conecta; erro da Meta vira aviso legível", async () => {
  const z = zernioFalso();
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ZERNIO_API_KEY: "chave-zernio" };
  const o = "https://loja.exemplo";
  const a1 = await acaoWhatsapp(new Request(`${o}/x`, form({ acao: "conectar" })), env, new URL(`${o}/x`), "/p", { fetch: z.fetch });
  const v = new URL(`${z.ultimoConnect.redirect_url}?accountId=${"d".repeat(24)}&profileId=${PERFIL}`);
  assert.match(decodeURIComponent(local(await voltaDoWhatsapp(com(v, biscoito(a1)), env, v, { fetch: z.fetch }))), /não apareceu/);
  assert.equal(await lerConexaoWhatsapp(env), null);
  const a2 = await acaoWhatsapp(new Request(`${o}/x`, form({ acao: "conectar" })), env, new URL(`${o}/x`), "/p", { fetch: z.fetch });
  const v2 = new URL(`${z.ultimoConnect.redirect_url}?error=connection_cancelled`);
  assert.match(decodeURIComponent(local(await voltaDoWhatsapp(com(v2, biscoito(a2)), env, v2, { fetch: z.fetch }))), /cancelada/);
});

async function conectado() {
  const z = zernioFalso();
  const env = { VISITAS: kv(), PAINEL_TOKEN: "tok", ZERNIO_API_KEY: "chave-zernio" };
  const o = "https://loja.exemplo";
  const a = await acaoWhatsapp(new Request(`${o}/x`, form({ acao: "conectar" })), env, new URL(`${o}/x`), "/p", { fetch: z.fetch });
  z.cadastrar();
  const v = new URL(`${z.ultimoConnect.redirect_url}?accountId=${CONTA}&profileId=${PERFIL}`);
  await voltaDoWhatsapp(com(v, biscoito(a)), env, v, { fetch: z.fetch });
  return { z, env, o };
}
const mensagem = (tel, referral) => ({ event: "message.received", accountId: CONTA, metadata: referral ? { referral } : undefined,
  message: { id: "m1", conversationId: "conv1", direction: "incoming", text: "oi", sender: { phoneNumber: tel } } });
async function webhook(env, o, corpo, segredo) {
  const cru = JSON.stringify(corpo);
  const assinatura = await hmac(segredo ?? (await env.VISITAS.get("conector:z:segredo")), cru);
  return rotaConectorZernio(new Request(`${o}/conector/zernio/webhook`, { method: "POST", body: cru, headers: { "x-zernio-signature": assinatura } }), env, new URL(`${o}/conector/zernio/webhook`));
}

test("mensagem vinda de anúncio fica guardada (primeiro toque); assinatura errada = 401", async () => {
  const { env, o } = await conectado();
  assert.equal((await webhook(env, o, mensagem("+5511988887777", { ctwa_clid: "clid1", source_id: "120200", headline: "Oferta" }), "errado")).status, 401);
  assert.equal((await webhook(env, o, mensagem("+5511988887777", { ctwa_clid: "clid1", source_id: "120200", headline: "Oferta" }))).status, 200);
  await webhook(env, o, mensagem("551188887777", { ctwa_clid: "clid2", source_id: "999" })); // mesmo número sem o 9, outro anúncio
  assert.ok(![...env.VISITAS.m.keys()].some((k) => k.includes("88887777")), "telefone não aparece no nome da chave");
  const conversa = JSON.parse(env.VISITAS.m.get(`wa:conversa:${await hashTel("11988887777")}`));
  assert.equal(conversa.anuncio.adId, "120200", "o primeiro anúncio fica");
  const n = await lerNumerosWhatsapp(env);
  assert.equal(n.conversas, 1); assert.equal(n.deAnuncio, 1);
  const outra = await webhook(env, o, { ...mensagem("+5521977776666"), accountId: "e".repeat(24) });
  assert.equal((await outra.json()).ignorado, "conta desconhecida");
});

test("venda paga do telefone que veio do anúncio vai à Meta pelo Zernio, uma vez; recusa (eventsFailed) conta como falha", async () => {
  const { z, env, o } = await conectado();
  await webhook(env, o, mensagem("+5511988887777", { ctwa_clid: "clid1", source_id: "120200" }));
  const pedido = { plataforma: "cakto", pedidoId: "p1", status: "pago", totalCentavos: 9700, moeda: "BRL", cliente: { telefone: "(11) 98888-7777" } };
  assert.equal(await compraPeloWhatsapp(env, pedido, o, { fetch: z.fetch }), "enviado");
  assert.equal(z.conversoes.length, 1);
  assert.equal(z.conversoes[0].value, 97); assert.equal(z.conversoes[0].accountId, CONTA); assert.equal(z.conversoes[0].conversationId, "conv1"); assert.equal(z.conversoes[0].phoneE164, "+5511988887777");
  assert.equal(await compraPeloWhatsapp(env, pedido, o, { fetch: z.fetch }), "enviado");
  assert.equal(z.conversoes.length, 1, "não manda duas vezes");
  assert.equal(await compraPeloWhatsapp(env, { ...pedido, pedidoId: "p2", cliente: { telefone: "21900000000" } }, o, { fetch: z.fetch }), null, "telefone sem conversa: nada");
  z.recusar = true;
  assert.equal(await compraPeloWhatsapp(env, { ...pedido, pedidoId: "p3" }, o, { fetch: z.fetch }), "falhou");
  assert.match((await lerNumerosWhatsapp(env)).ultimoErro, /recusou/);
});

test("Batfy cliente (sem chave) fala com o central assinando; central recusa cliente desconhecido e repassa mensagens", async () => {
  const z = zernioFalso();
  const cen = { VISITAS: kv(), ZERNIO_API_KEY: "chave-zernio", CONECTOR_CLIENTES: `cliente.exemplo=${SEG}` };
  const cli = { VISITAS: kv(), PAINEL_TOKEN: "tok", CONECTOR_URL: "https://central.exemplo", CONECTOR_SEGREDO: SEG };
  // rede: chamadas ao central caem na rota dele; ao Zernio, no falso; ao cliente, na rota de evento
  const rede = async (u, init) => {
    const x = new URL(u);
    if (x.host === "central.exemplo") return rotaConectorZernio(new Request(u, init), cen, x, { fetch: rede });
    if (x.host === "cliente.exemplo") return receberEventoWhatsapp(new Request(u, init), cli);
    return z.fetch(u, init);
  };
  const o = "https://cliente.exemplo";
  const r1 = await acaoWhatsapp(new Request(`${o}/x`, form({ acao: "conectar" })), cli, new URL(`${o}/x`), "/p", { fetch: rede });
  assert.equal(local(r1), "https://zernio.com/connect/abc");
  assert.ok(z.perfis.some((p) => p.name === "Batfy · cliente.exemplo"));
  z.cadastrar();
  const v = new URL(`${z.ultimoConnect.redirect_url}?accountId=${CONTA}&profileId=${PERFIL}`);
  assert.match(local(await voltaDoWhatsapp(com(v, biscoito(r1)), cli, v, { fetch: rede })), /wa=conectado/);
  assert.equal(z.webhooks[0].url, "https://central.exemplo/conector/zernio/webhook", "um webhook só, no central");
  assert.equal(await cen.VISITAS.get(`conector:z:conta:${CONTA}`), "cliente.exemplo");

  // mensagem chega no central e é repassada ao cliente
  const cru = JSON.stringify(mensagem("+5511988887777", { ctwa_clid: "x", source_id: "1" }));
  const ass = await hmac(await cen.VISITAS.get("conector:z:segredo"), cru);
  const r = await rotaConectorZernio(new Request("https://central.exemplo/conector/zernio/webhook", { method: "POST", body: cru, headers: { "x-zernio-signature": ass } }), cen, new URL("https://central.exemplo/conector/zernio/webhook"), { fetch: rede });
  assert.equal(r.status, 200);
  assert.equal((await lerNumerosWhatsapp(cli)).deAnuncio, 1, "o cliente recebeu e guardou");

  // cliente com segredo errado ou host não cadastrado
  const falso = centralDoWhatsapp({ CONECTOR_URL: "https://central.exemplo", CONECTOR_SEGREDO: "outro-segredo-qualquer-xx" }, "https://golpe.exemplo", rede);
  await assert.rejects(falso.pedir("conectar", { volta: `https://golpe.exemplo/whatsapp/volta/${"a".repeat(48)}` }), /não autorizado/);
  // cliente não consegue mandar conversão de número de outro
  const outro = { ...cli, CONECTOR_SEGREDO: SEG };
  const c2 = centralDoWhatsapp(outro, "https://cliente.exemplo", rede);
  assert.equal((await c2.pedir("conversao", { accountId: "f".repeat(24), eventId: "e", value: 1 })).ok, false);
  // assinatura de uma ação não serve para outra (pedido de "conta" reaproveitado como "desconectar")
  let capturado;
  const espia = async (u, init) => { capturado = { u, init }; return rede(u, init); };
  await centralDoWhatsapp(cli, "https://cliente.exemplo", espia).pedir("conta", { accountId: CONTA });
  const h = capturado.init.headers;
  const replay = await rotaConectorZernio(new Request("https://central.exemplo/conector/zernio/desconectar", { method: "POST", body: capturado.init.body, headers: h }), cen, new URL("https://central.exemplo/conector/zernio/desconectar"), { fetch: rede });
  assert.equal(replay.status, 401);
  // evento sem assinatura no cliente
  assert.equal((await receberEventoWhatsapp(new Request(`${o}/whatsapp/evento`, { method: "POST", body: cru }), cli)).status, 401);
});

test("volta do central para outro host é recusada (não dá para mandar a pessoa a um site de fora)", async () => {
  const z = zernioFalso();
  const cen = { VISITAS: kv(), ZERNIO_API_KEY: "chave-zernio", CONECTOR_CLIENTES: `cliente.exemplo=${SEG}` };
  const c = centralDoWhatsapp({ CONECTOR_URL: "https://central.exemplo", CONECTOR_SEGREDO: SEG }, "https://cliente.exemplo",
    async (u, init) => rotaConectorZernio(new Request(u, init), cen, new URL(u), { fetch: z.fetch }));
  await assert.rejects(c.pedir("conectar", { volta: `https://golpe.exemplo/whatsapp/volta/${"a".repeat(48)}` }), /volta inválido/);
});
