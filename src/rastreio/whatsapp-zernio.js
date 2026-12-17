// WhatsApp oficial pelo Zernio, em um clique, pensado para muita gente (conexão por um clique, página de cadastro hospedada pelo Zernio).
//
// Duas pontas, no mesmo código (como o "Entrar com Facebook"):
//   CENTRAL = o Batfy com a chave do Zernio (segredo ZERNIO_API_KEY). Cria um perfil do Zernio por Batfy cliente,
//             abre a página de cadastro da Meta hospedada pelo Zernio, recebe o webhook ÚNICO e repassa cada mensagem
//             ao Batfy dono do número, e manda as vendas à Meta pelo Zernio. A chave nunca sai do central.
//   CLIENTE = qualquer Batfy. Com a chave, é o próprio central; senão fala com CONECTOR_URL, assinando cada pedido
//             com CONECTOR_SEGREDO (o central conhece os clientes por CONECTOR_CLIENTES = "host=segredo, host2=segredo2").
//
// O que o número traz para o rastreio: a conversa que começou num anúncio "Clique para o WhatsApp" chega com o
// `referral` (anúncio, ctwa_clid). Quando a venda daquele telefone é paga, a Compra vai à Meta pelo canal do WhatsApp
// (POST /v1/whatsapp/conversions), e o ROAS do anúncio de WhatsApp conta.
//
// KV (cliente): wa:conexao = { accountId, telefone, nome, quando } · wa:conversa:<hash> = { conversationId, anuncio, quando }
//               wa:compra:<eventId> (já mandada) · wa:numeros = { conversas, deAnuncio, vendas, falhas, ultimoErro }
// KV (central): conector:z:perfil:<host> · conector:z:conta:<accountId> = host · conector:z:segredo
// Assinaturas entre Batfy: cliente→central = HMAC(segredo, "cliente.<acao>.<host>.<ts>.<corpo>"); central→cliente = HMAC(segredo, "evento.<host>.<ts>.<corpo>").
// O telefone não aparece no nome das chaves: wa:conversa:<sha256 do telefone normalizado>.
import { telefoneParaHash, sha256 } from "./pedido.js";
import { aleatorio, hmac, mesmo, cookieDeVolta, lerCookie, origemOk } from "./assinatura.js";
import { eventIdDaCompra } from "./compra.js";

const ID = /^[a-f0-9]{24}$/;
const ESTADO = /^[a-f0-9]{48}$/;
const EVENTOS = ["message.received", "account.connected", "account.disconnected"];
const MAX_FILTRO = 50; // acima disso o Zernio recebe a assinatura sem filtro (o roteamento por conta continua valendo)
const COOKIE = "bf_wa";
const MAX_CORPO = 100000;
const base = (env) => String(env.ZERNIO_API_BASE_URL || "").trim().replace(/\/+$/, "") || "https://zernio.com/api";
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
const str = (x) => (typeof x === "string" && x.trim() ? x.trim() : null);

// Mesmo celular com e sem o 9 (o WhatsApp às vezes manda sem): Brasil casa por DDD + 8 últimos dígitos.
export function chaveDoTelefone(tel) {
  const d = telefoneParaHash(tel);
  if (!d) return null;
  return /^55\d{10,11}$/.test(d) ? `55${d.slice(2, 4)}${d.slice(-8)}` : d;
}

export class ErroZernio extends Error { constructor(msg, status) { super(msg); this.status = status; } }
async function zernio(env, caminho, corpo, metodo, f) {
  const r = await f(`${base(env)}/v1/${caminho}`, { method: metodo || (corpo ? "POST" : "GET"), headers: { authorization: `Bearer ${env.ZERNIO_API_KEY}`, "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroZernio(str(d.error) || str(d.message) || `Zernio respondeu ${r.status}`, r.status);
  return d;
}

// ================= CENTRAL =================
export const ehCentral = (env) => Boolean(env.ZERNIO_API_KEY);
function clientes(env) {
  const m = new Map();
  for (const par of String(env.CONECTOR_CLIENTES || "").split(/[\s,]+/).filter(Boolean)) {
    const i = par.indexOf("=");
    if (i > 0 && par.length - i > 16) m.set(par.slice(0, i).toLowerCase(), par.slice(i + 1));
  }
  return m;
}

async function perfilDoHost(env, host, f) {
  const k = `conector:z:perfil:${host}`;
  const gravado = await env.VISITAS.get(k);
  const { profiles = [] } = await zernio(env, "profiles", null, null, f);
  if (gravado && profiles.some((p) => p._id === gravado)) return gravado;
  const nome = `Batfy · ${host}`;
  let id = (profiles.find((p) => p.name === nome) || {})._id;
  if (!id) {
    try { id = (await zernio(env, "profiles", { name: nome }, null, f)).profile._id; }
    catch (e) {
      if (!(e instanceof ErroZernio && e.status === 409)) throw e;
      id = ((await zernio(env, "profiles", null, null, f)).profiles || []).find((p) => p.name === nome)?._id;
      if (!id) throw e;
    }
  }
  await env.VISITAS.put(k, id);
  return id;
}

async function whatsappsDoPerfil(env, profileId, f) {
  const { accounts = [] } = await zernio(env, `accounts?profileId=${encodeURIComponent(profileId)}`, null, null, f);
  return accounts.filter((a) => a.platform === "whatsapp" && a.isActive && (typeof a.profileId === "string" ? a.profileId : a.profileId && a.profileId._id) === profileId)
    .map((a) => { const dig = String(a.username || "").replace(/\D/g, ""); return { accountId: a._id, telefone: dig ? `+${dig}` : null, nome: a.displayName || null }; });
}

// Assinatura única do central, filtrada aos perfis dos clientes (o roteamento é por conta, então sobra é ignorada).
async function sincronizarWebhook(env, origemCentral, f) {
  let segredo = await env.VISITAS.get("conector:z:segredo"), novo = false;
  if (!segredo) { segredo = aleatorio(); novo = true; await env.VISITAS.put("conector:z:segredo", segredo); }
  // filtro montado da própria lista do Zernio (perfis "Batfy · host"): sem lista no KV para duas conexões disputarem
  const perfis = ((await zernio(env, "profiles", null, null, f)).profiles || []).filter((p) => String(p.name || "").startsWith("Batfy · ")).map((p) => p._id);
  const url = `${origemCentral}/conector/zernio/webhook`;
  const { webhooks = [] } = await zernio(env, "webhooks/settings", null, null, f);
  let achada = webhooks.find((w) => w.url === url);
  if (achada && novo) { await zernio(env, `webhooks/settings?webhookId=${encodeURIComponent(achada._id)}`, null, "DELETE", f).catch(() => {}); achada = null; }
  const filtro = perfis.length > MAX_FILTRO ? [] : perfis;
  if (achada) await zernio(env, "webhooks/settings", { webhookId: achada._id, profileIds: filtro, isActive: true }, "PUT", f);
  else await zernio(env, "webhooks/settings", { name: "Batfy (rastreio)", url, secret: segredo, events: EVENTOS, profileIds: filtro, isActive: true }, null, f);
}

// As operações do central. host = Batfy cliente (já autenticado).
export const central = {
  async conectar(env, host, { volta, coexistencia = true }, f) {
    const profileId = await perfilDoHost(env, host, f);
    const [ja] = await whatsappsDoPerfil(env, profileId, f);
    if (ja) return { conta: await this.registrar(env, host, profileId, ja) };
    const q = new URLSearchParams({ profileId, redirect_url: volta, onboarding: coexistencia ? "business_app" : "api", signup: "hosted", brandName: "Batfy", language: "pt-BR" });
    const { authUrl } = await zernio(env, `connect/whatsapp?${q}`, null, null, f);
    const u = new URL(authUrl);
    if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) throw new ErroZernio("O Zernio devolveu um endereço inseguro.", 502);
    return { authUrl };
  },
  async conta(env, host, accountId, f) {
    if (!ID.test(String(accountId))) return null;
    const profileId = await perfilDoHost(env, host, f);
    const achada = (await whatsappsDoPerfil(env, profileId, f)).find((a) => a.accountId === accountId);
    return achada ? this.registrar(env, host, profileId, achada) : null; // a volta só vale se o número estiver NO perfil deste cliente
  },
  async registrar(env, host, profileId, conta) {
    await env.VISITAS.put(`conector:z:conta:${conta.accountId}`, host);
    // a assinatura do webhook é sincronizada por quem chamou (operar), que conhece a origem do central
    return conta;
  },
  async conversao(env, host, d, f) {
    if ((await env.VISITAS.get(`conector:z:conta:${d.accountId}`)) !== host) return { ok: false, erro: "número não é deste Batfy" };
    const corpo = { accountId: d.accountId, eventName: d.eventName || "Purchase", eventId: String(d.eventId).slice(0, 100), eventTime: Math.floor(Number(d.eventTime) || Date.now() / 1000),
      value: Number(d.value) || 0, currency: String(d.currency || "BRL").slice(0, 3).toUpperCase(), ...(d.conversationId ? { conversationId: d.conversationId } : {}), ...(d.phoneE164 ? { phoneE164: d.phoneE164 } : {}) };
    const r = await zernio(env, "whatsapp/conversions", corpo, null, f);
    if (Number(r.eventsFailed) > 0) return { ok: false, erro: `a Meta recusou o evento${r.traceId ? ` (trace ${r.traceId})` : ""}` }; // 200 com eventsFailed > 0 é recusa
    return { ok: true };
  },
  async desconectar(env, host, accountId, f) {
    if ((await env.VISITAS.get(`conector:z:conta:${accountId}`)) !== host) return { ok: false };
    await zernio(env, `accounts/${encodeURIComponent(accountId)}`, null, "DELETE", f).catch((e) => { if (!(e instanceof ErroZernio && e.status === 404)) throw e; });
    if (env.VISITAS.delete) await env.VISITAS.delete(`conector:z:conta:${accountId}`);
    return { ok: true };
  },
};

// Rotas do central: /conector/zernio/{conectar,conta,conversao,desconectar} (clientes, assinadas) e /conector/zernio/webhook (Zernio).
export async function rotaConectorZernio(req, env, url, util = {}) {
  const f = util.fetch || fetch;
  if (!ehCentral(env) || req.method !== "POST") return new Response("Não encontrado", { status: 404 });
  const acao = url.pathname.split("/")[3] || "";
  if (Number(req.headers.get("content-length") || 0) > MAX_CORPO) return new Response("grande demais", { status: 413 });
  const cru = await req.text();
  if (cru.length > MAX_CORPO) return new Response("grande demais", { status: 413 });

  if (acao === "webhook") {
    const segredo = await env.VISITAS.get("conector:z:segredo");
    const assinatura = (req.headers.get("x-zernio-signature") || "").replace(/^sha256=/, "");
    if (!segredo || !mesmo(assinatura, await hmac(segredo, cru))) return new Response("assinatura inválida", { status: 401 });
    let p; try { p = JSON.parse(cru); } catch { return new Response("json inválido", { status: 400 }); }
    const accountId = str(obj(p.account)?.id) || str(obj(p.account)?.accountId) || str(p.accountId);
    const host = accountId && (await env.VISITAS.get(`conector:z:conta:${accountId}`));
    if (!host) return Response.json({ ok: true, ignorado: "conta desconhecida" }); // outro sistema na mesma conta do Zernio
    if (host === url.host) { await processarEvento(env, p); return Response.json({ ok: true }); }
    const seg = clientes(env).get(host);
    if (!seg) return Response.json({ ok: true, ignorado: "cliente sem segredo" });
    const ts = String(Date.now());
    try {
      const r = await f(`https://${host}/whatsapp/evento`, { method: "POST", signal: AbortSignal.timeout(8000), headers: { "content-type": "application/json", "x-batfy-ts": ts, "x-batfy-assinatura": await hmac(seg, `evento.${host}.${ts}.${cru}`) }, body: cru });
      return r.ok ? Response.json({ ok: true }) : new Response("cliente recusou", { status: 502 }); // 5xx: o Zernio tenta de novo
    } catch { return new Response("cliente não respondeu", { status: 502 }); }
  }

  // pedido de um cliente: x-batfy-host + x-batfy-ts + x-batfy-assinatura = HMAC(segredo, cliente.acao.host.ts.corpo)
  const host = String(req.headers.get("x-batfy-host") || "").toLowerCase();
  const seg = clientes(env).get(host), ts = Number(req.headers.get("x-batfy-ts"));
  if (!seg || !(Math.abs(Date.now() - ts) < 300000) || !mesmo(req.headers.get("x-batfy-assinatura") || "", await hmac(seg, `cliente.${acao}.${host}.${ts}.${cru}`))) return Response.json({ erro: "cliente não autorizado" }, { status: 401 });
  let d; try { d = JSON.parse(cru); } catch { return Response.json({ erro: "json inválido" }, { status: 400 }); }
  try {
    const r = await operar(env, host, url.origin, acao, d, f);
    return r ? Response.json(r) : Response.json({ erro: "ação inválida" }, { status: 400 });
  } catch (e) { return Response.json({ erro: String((e && e.message) || e).slice(0, 200) }, { status: e instanceof ErroZernio && e.status < 500 ? 400 : 502 }); }
}

async function operar(env, host, origemCentral, acao, d, f) {
  if (acao === "conectar") {
    const v = new URL(String(d.volta || ""));
    const local = v.protocol === "http:" && ["localhost", "127.0.0.1"].includes(v.hostname);
    if ((v.protocol !== "https:" && !local) || v.host.toLowerCase() !== host || !/^\/whatsapp\/volta\/[a-f0-9]{48}$/.test(v.pathname)) throw new ErroZernio("endereço de volta inválido", 400);
    const r = await central.conectar(env, host, { volta: v.toString(), coexistencia: d.coexistencia !== false }, f);
    if (r.conta) await sincronizarWebhook(env, origemCentral, f);
    return r;
  }
  if (acao === "conta") { const conta = await central.conta(env, host, d.accountId, f); if (conta) await sincronizarWebhook(env, origemCentral, f); return { conta }; }
  if (acao === "conversao") return central.conversao(env, host, d, f);
  if (acao === "desconectar") return central.desconectar(env, host, d.accountId, f);
  return null;
}

// ================= CLIENTE =================
// O central deste Batfy: ele mesmo (tem a chave) ou CONECTOR_URL + CONECTOR_SEGREDO. null = não configurado.
export function centralDoWhatsapp(env, origem, f = fetch) {
  const host = new URL(origem).host.toLowerCase();
  if (ehCentral(env)) return { pedir: (acao, d) => operar(env, host, origem, acao, d, f) };
  const c = String(env.CONECTOR_URL || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^/\s]+$/.test(c) || String(env.CONECTOR_SEGREDO || "").length < 16) return null;
  return {
    async pedir(acao, d) {
      const corpo = JSON.stringify(d), ts = String(Date.now());
      const r = await f(`${c}/conector/zernio/${acao}`, { method: "POST", headers: { "content-type": "application/json", "x-batfy-host": host, "x-batfy-ts": ts, "x-batfy-assinatura": await hmac(env.CONECTOR_SEGREDO, `cliente.${acao}.${host}.${ts}.${corpo}`) }, body: corpo });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new ErroZernio(j.erro || `central respondeu ${r.status}`, r.status);
      return j;
    },
  };
}

export const lerConexaoWhatsapp = async (env) => (await env.VISITAS.get("wa:conexao", "json").catch(() => null)) || null;
export const lerNumerosWhatsapp = async (env) => (await env.VISITAS.get("wa:numeros", "json").catch(() => null)) || { conversas: 0, deAnuncio: 0, vendas: 0, falhas: 0 };
async function somar(env, campo, extra = {}) {
  const n = await lerNumerosWhatsapp(env);
  n[campo] = (n[campo] || 0) + 1;
  await env.VISITAS.put("wa:numeros", JSON.stringify({ ...n, ...extra }));
}

const ir = (location, cookie) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) } });
const recusa = () => new Response("Não consegui confirmar que foi este navegador que começou a conexão. Volte ao painel do Batfy e clique em Conectar WhatsApp de novo.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

// POST /painel/<t>/whatsapp  acao = conectar (coexistencia=1|0) | desconectar
export async function acaoWhatsapp(req, env, url, base, util = {}) {
  if (!origemOk(req, url)) return new Response("origem inválida", { status: 403 });
  const f = await req.formData();
  const volta = (q) => ir(`${base}/entradas?aba=whatsapp&${q}`);
  const erro = (m) => volta(`wa_erro=${encodeURIComponent(String(m).slice(0, 160))}`);
  const c = centralDoWhatsapp(env, url.origin, util.fetch || fetch);
  if (!c) return erro("O WhatsApp não está configurado neste Batfy (falta ZERNIO_API_KEY, ou CONECTOR_URL e CONECTOR_SEGREDO).");
  try {
    if (f.get("acao") === "conectar") {
      const estado = aleatorio(), navegador = aleatorio();
      await env.VISITAS.put(`wa:estado:${estado}`, JSON.stringify({ navegador }), { expirationTtl: 1800 });
      const r = await c.pedir("conectar", { volta: `${url.origin}/whatsapp/volta/${estado}`, coexistencia: f.get("coexistencia") !== "0" });
      if (r.conta) { await env.VISITAS.put("wa:conexao", JSON.stringify({ ...r.conta, quando: Date.now() })); return volta("wa=conectado"); }
      return ir(r.authUrl, cookieDeVolta(COOKIE, navegador, "/whatsapp/volta", 1800));
    }
    if (f.get("acao") === "desconectar") {
      const atual = await lerConexaoWhatsapp(env);
      if (atual) await c.pedir("desconectar", { accountId: atual.accountId });
      if (env.VISITAS.delete) await env.VISITAS.delete("wa:conexao"); else await env.VISITAS.put("wa:conexao", "null");
      return volta("wa=saiu");
    }
  } catch (e) { return erro(`Não deu certo: ${(e && e.message) || "erro"}`); }
  return new Response("ação inválida", { status: 400 });
}

const MOTIVO = { connection_cancelled: "A conexão foi cancelada na janela da Meta.", one_whatsapp_per_profile: "Este Batfy já tem um número conectado. Desconecte o atual antes.",
  whatsapp_number_already_connected: "Este número já está conectado em outra conta. Desconecte lá antes.", whatsapp_number_pinned_to_profile: "Este número já está conectado em outra conta. Desconecte lá antes.",
  payment_required: "A conta do Zernio precisa de um meio de pagamento. Avise o administrador.", session_expired: "A página de conexão expirou. Tente de novo." };

// GET /whatsapp/volta/<estado>?accountId=&profileId=  (ou ?error=)
export async function voltaDoWhatsapp(req, env, url, util = {}) {
  if (!env.PAINEL_TOKEN) return new Response("Não encontrado", { status: 404 });
  const estado = url.pathname.split("/")[3] || "";
  const guardado = ESTADO.test(estado) ? await env.VISITAS.get(`wa:estado:${estado}`, "json").catch(() => null) : null;
  // sem estado válido E o cookie do navegador que começou, não há redirecionamento para o painel (que leva o token)
  if (!guardado || !mesmo(lerCookie(req, COOKIE), String(guardado.navegador || ""))) return recusa();
  await env.VISITAS.delete(`wa:estado:${estado}`);
  const limpa = cookieDeVolta(COOKIE, "", "/whatsapp/volta", 0);
  const painel = `/painel/${env.PAINEL_TOKEN}/entradas?aba=whatsapp`;
  const erro = (m) => ir(`${painel}&wa_erro=${encodeURIComponent(m)}`, limpa);
  const motivo = url.searchParams.get("error");
  if (motivo !== null) return erro(MOTIVO[motivo] || "A Meta não concluiu a conexão. Tente de novo.");
  const c = centralDoWhatsapp(env, url.origin, util.fetch || fetch);
  const accountId = url.searchParams.get("accountId") || "";
  if (!c || !ID.test(accountId)) return erro("Volta da Meta sem o número. Tente de novo.");
  try {
    const { conta } = await c.pedir("conta", { accountId });
    if (!conta) return erro("O número não apareceu na sua conexão. Tente de novo.");
    await env.VISITAS.put("wa:conexao", JSON.stringify({ ...conta, quando: Date.now() }));
  } catch (e) { return erro(`Não consegui confirmar o número: ${(e && e.message) || "erro"}`); }
  return ir(`${painel}&wa=conectado`, limpa);
}

// POST /whatsapp/evento — o central repassa a mensagem assinada com o segredo deste cliente.
export async function receberEventoWhatsapp(req, env) {
  const seg = String(env.CONECTOR_SEGREDO || "");
  if (Number(req.headers.get("content-length") || 0) > MAX_CORPO) return new Response("grande demais", { status: 413 });
  const cru = await req.text();
  const ts = Number(req.headers.get("x-batfy-ts"));
  const host = new URL(req.url).host.toLowerCase();
  if (seg.length < 16 || !(Math.abs(Date.now() - ts) < 300000) || !mesmo(req.headers.get("x-batfy-assinatura") || "", await hmac(seg, `evento.${host}.${ts}.${cru}`))) return new Response("assinatura inválida", { status: 401 });
  let p; try { p = JSON.parse(cru); } catch { return new Response("json inválido", { status: 400 }); }
  await processarEvento(env, p);
  return Response.json({ ok: true });
}

// Mensagem recebida: guarda de qual anúncio a conversa veio (primeiro toque fica).
export async function processarEvento(env, p) {
  const conexao = await lerConexaoWhatsapp(env);
  const accountId = str(obj(p.account)?.id) || str(obj(p.account)?.accountId) || str(p.accountId);
  if (!conexao || accountId !== conexao.accountId) return;
  if (p.event === "account.disconnected") { await env.VISITAS.put("wa:conexao", JSON.stringify({ ...conexao, caiu: Date.now() })); return; }
  if (p.event !== "message.received") return;
  const m = obj(p.message) || {};
  if (str(m.direction) === "outgoing") return;
  const chave = chaveDoTelefone(str(obj(m.sender)?.phoneNumber));
  if (!chave) return;
  const r = obj(obj(p.metadata)?.referral) || obj(m.referral) || obj(p.referral);
  const anuncio = r && (str(r.ctwa_clid) || str(r.source_id)) ? { ctwaClid: str(r.ctwa_clid), adId: str(r.source_id) || str(r.sourceId), titulo: str(r.headline), url: str(r.source_url) } : null;
  const k = `wa:conversa:${await sha256(chave)}`;
  const antes = await env.VISITAS.get(k, "json").catch(() => null);
  const conversa = { conversationId: str(m.conversationId) || (antes && antes.conversationId) || null, anuncio: (antes && antes.anuncio) || anuncio, quando: (antes && antes.quando) || Date.now() };
  const mudou = !antes || antes.conversationId !== conversa.conversationId || (!antes.anuncio && conversa.anuncio);
  if (mudou) await env.VISITAS.put(k, JSON.stringify(conversa), { expirationTtl: 90 * 86400 }); // mensagem repetida não grava de novo
  if (!antes) await somar(env, "conversas");
  if (anuncio && !(antes && antes.anuncio)) await somar(env, "deAnuncio");
}

// Venda paga: se o telefone do comprador conversou vindo de um anúncio, a Compra vai à Meta pelo WhatsApp.
// Devolve "enviado" | "falhou" | null (não se aplica). Nunca lança.
export async function compraPeloWhatsapp(env, pedido, origem, util = {}) {
  try {
    if (!env.VISITAS || pedido.status !== "pago") return null;
    const conexao = await lerConexaoWhatsapp(env);
    const chave = conexao && chaveDoTelefone(pedido.cliente && pedido.cliente.telefone);
    if (!chave) return null;
    const conversa = await env.VISITAS.get(`wa:conversa:${await sha256(chave)}`, "json").catch(() => null);
    if (!conversa || !conversa.anuncio) return null;
    const eventId = eventIdDaCompra(pedido);
    if (await env.VISITAS.get(`wa:compra:${eventId}`)) return "enviado";
    const c = origem && centralDoWhatsapp(env, origem, util.fetch || fetch);
    if (!c) return null;
    const tel = telefoneParaHash(pedido.cliente.telefone);
    const r = await c.pedir("conversao", { accountId: conexao.accountId, eventName: "Purchase", eventId, eventTime: Math.floor(Date.now() / 1000),
      value: Math.round(Number(pedido.totalCentavos) || 0) / 100, currency: pedido.moeda || "BRL", conversationId: conversa.conversationId, phoneE164: tel ? `+${tel}` : undefined });
    if (r.ok) { await env.VISITAS.put(`wa:compra:${eventId}`, "1", { expirationTtl: 60 * 86400 }); await somar(env, "vendas"); return "enviado"; }
    await somar(env, "falhas", { ultimoErro: String(r.erro || "recusado").slice(0, 200) });
    return "falhou";
  } catch (e) {
    await somar(env, "falhas", { ultimoErro: String((e && e.message) || e).slice(0, 200) }).catch(() => {});
    return "falhou";
  }
}
