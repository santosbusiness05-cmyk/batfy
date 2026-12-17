// "Entrar com Facebook": conecta um perfil da Meta sem colar token, pensado para muita gente.
//
// Duas pontas, no mesmo código:
//   CENTRAL  = o Batfy que tem o app da Meta (segredos META_APP_ID e META_APP_SECRET). Faz o login no Facebook,
//              troca o código por um token de 60 dias e entrega o token UMA vez para o Batfy que pediu.
//   CLIENTE  = qualquer Batfy. Usa o próprio app se tiver os segredos; senão o central de CONECTOR_URL.
// O segredo do app nunca sai do central; o token nunca passa pela URL do navegador (vai por um código de uso único,
// buscado servidor a servidor). O central só devolve para os endereços que conhece (o próprio e CONECTOR_DESTINOS).
// A volta ao cliente só leva ao painel se o navegador tiver o cookie posto no começo (o redirecionamento leva o token
// do painel na URL; sem o cookie, um `estado` vazado bastaria para alguém recebê-lo).
// O começo no central não grava nada: o `state` do Facebook é um selo assinado com o segredo do app.
//
// Rotas:
//   POST /painel/<t>/meta-facebook        (cliente) começa: guarda o estado, põe o cookie e manda o navegador ao central
//   GET  /conector/meta/inicio?volta&estado (central) abre a janela do Facebook
//   GET  /conector/meta/volta?code&state    (central) volta do Facebook; troca o código; devolve ?codigo= ao cliente
//   POST /conector/meta/pegar {codigo}      (central) entrega o token uma vez
//   GET  /meta/volta?estado&codigo|erro     (cliente) confere estado + cookie, busca o token, cria o perfil, volta ao painel
import { adicionarPerfil } from "./conexao-meta.js";
import { aleatorio, mesmo, selar, abrirSelo, cookieDeVolta, lerCookie, origemOk } from "./assinatura.js";

const ESCOPOS = "ads_read,ads_management,business_management";
const VALIDADE_S = 600; // estado da conexão: 10 minutos
const CODIGO_S = 300; // código de entrega do token: 5 minutos
const HEX48 = /^[a-f0-9]{48}$/;
const COOKIE = "bf_fb";
const versao = (env) => env.META_API_VERSION || "v25.0";

export const temAppProprio = (env) => Boolean(env.META_APP_ID && env.META_APP_SECRET);
// Onde fica o central para este Batfy: ele mesmo (tem o app) ou CONECTOR_URL. null = botão não aparece.
export function urlDoCentral(env, origem) {
  if (temAppProprio(env)) return origem;
  const c = String(env.CONECTOR_URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[^/\s]+$/.test(c) ? c : null;
}

// Endereço de volta aceito pelo central: https (ou localhost em teste), caminho /meta/volta, host conhecido.
export function voltaPermitida(env, origemCentral, volta) {
  let u;
  try { u = new URL(volta); } catch { return false; }
  const local = u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
  if (u.protocol !== "https:" && !local) return false;
  if (u.pathname !== "/meta/volta" || u.search || u.hash || u.username || u.password) return false;
  const conhecidos = new Set([new URL(origemCentral).host, ...String(env.CONECTOR_DESTINOS || "").split(/[\s,]+/).filter(Boolean).map((h) => h.toLowerCase())]);
  return conhecidos.has(u.host.toLowerCase());
}

const ir = (location, cookie) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) } });
const comQuery = (base, q) => `${base}?${new URLSearchParams(q)}`;
const recusa = () => new Response("Não consegui confirmar que foi este navegador que começou a conexão. Volte ao painel do Batfy e clique em Entrar com Facebook de novo.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

// ---------- cliente ----------
export async function comecarFacebook(req, env, url, base) {
  if (!origemOk(req, url)) return new Response("origem inválida", { status: 403 });
  const central = urlDoCentral(env, url.origin);
  if (!central) return ir(`${base}/entradas?aba=anuncios&meta_erro=${encodeURIComponent("Entrar com Facebook não está configurado neste Batfy (falta META_APP_ID/META_APP_SECRET ou CONECTOR_URL).")}`);
  const estado = aleatorio(), navegador = aleatorio();
  await env.VISITAS.put(`meta-fb:estado:${estado}`, JSON.stringify({ navegador, quando: Date.now() }), { expirationTtl: VALIDADE_S });
  return ir(comQuery(`${central}/conector/meta/inicio`, { volta: `${url.origin}/meta/volta`, estado }), cookieDeVolta(COOKIE, navegador, "/meta/volta", VALIDADE_S));
}

async function pegarToken(central, codigo, buscar) {
  // o código acabou de ser gravado no central: se o KV ainda não o mostra ali, tenta de novo
  let ultimo = "erro";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500));
    const r = await buscar(`${central}/conector/meta/pegar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.token) return d;
    ultimo = d.erro || `central respondeu ${r.status}`;
    if (r.status !== 404) break;
  }
  throw new Error(ultimo);
}

export async function voltaDoFacebook(req, env, url, util = {}) {
  const buscar = util.fetch || fetch;
  if (!env.PAINEL_TOKEN) return new Response("Não encontrado", { status: 404 });
  const estado = url.searchParams.get("estado") || "";
  const chave = `meta-fb:estado:${estado}`;
  const guardado = HEX48.test(estado) ? await env.VISITAS.get(chave, "json").catch(() => null) : null;
  // sem estado válido E o cookie do navegador que começou, não há redirecionamento para o painel
  if (!guardado || !mesmo(lerCookie(req, COOKIE), String(guardado.navegador || ""))) return recusa();
  await env.VISITAS.delete(chave); // uso único
  const limpa = cookieDeVolta(COOKIE, "", "/meta/volta", 0);
  const painel = `/painel/${env.PAINEL_TOKEN}/entradas?aba=anuncios`;
  const falhou = (msg) => ir(`${painel}&meta_erro=${encodeURIComponent(msg)}`, limpa);
  const erro = url.searchParams.get("erro");
  if (erro) return falhou(erro === "cancelado" ? "A conexão foi cancelada na janela do Facebook." : "O Facebook não concluiu a conexão. Tente de novo.");
  const central = urlDoCentral(env, url.origin);
  const codigo = url.searchParams.get("codigo") || "";
  if (!central || !HEX48.test(codigo)) return falhou("Volta do Facebook sem código. Tente de novo.");
  let dado;
  try { dado = await pegarToken(central, codigo, buscar); }
  catch (e) { return falhou(`Não consegui buscar o acesso: ${(e && e.message) || "erro"}`); }
  const msg = await adicionarPerfil(env, dado.token, buscar, { via: "facebook", expira: Number(dado.expira) || null });
  return msg ? falhou(msg) : ir(`${painel}&meta=conectado`, limpa);
}

// ---------- central ----------
export async function rotaConector(req, env, url, util = {}) {
  const buscar = util.fetch || fetch;
  const p = url.pathname;
  if (!temAppProprio(env)) return new Response("Não encontrado", { status: 404 });
  const retorno = `${url.origin}/conector/meta/volta`;

  if (p === "/conector/meta/inicio" && req.method === "GET") {
    const volta = url.searchParams.get("volta") || "", estado = url.searchParams.get("estado") || "";
    if (!HEX48.test(estado) || !voltaPermitida(env, url.origin, volta)) return new Response("Endereço de volta não autorizado.", { status: 400 });
    const state = await selar(env.META_APP_SECRET, "fb-state", { volta, estado }, VALIDADE_S * 1000); // nada gravado aqui
    return ir(comQuery(`https://www.facebook.com/${versao(env)}/dialog/oauth`, { client_id: env.META_APP_ID, redirect_uri: retorno, state, scope: ESCOPOS, response_type: "code" }));
  }

  if (p === "/conector/meta/volta" && req.method === "GET") {
    const sessao = await abrirSelo(env.META_APP_SECRET, "fb-state", url.searchParams.get("state"));
    if (!sessao || !voltaPermitida(env, url.origin, sessao.volta)) return new Response("A conexão expirou. Volte ao Batfy e clique em Entrar com Facebook de novo.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
    const devolver = (q) => ir(comQuery(sessao.volta, { estado: sessao.estado, ...q }));
    if (url.searchParams.get("error")) return devolver({ erro: url.searchParams.get("error_reason") === "user_denied" ? "cancelado" : "falhou" });
    const code = url.searchParams.get("code") || "";
    if (!code) return devolver({ erro: "falhou" });
    try {
      const g = `https://graph.facebook.com/${versao(env)}/oauth/access_token`;
      const curto = await (await buscar(comQuery(g, { client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, redirect_uri: retorno, code }))).json();
      if (!curto.access_token) throw new Error("sem token");
      const longo = await (await buscar(comQuery(g, { grant_type: "fb_exchange_token", client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, fb_exchange_token: curto.access_token }))).json();
      const token = longo.access_token || curto.access_token;
      const segundos = Number(longo.expires_in || curto.expires_in) || 0;
      const codigo = aleatorio();
      await env.VISITAS.put(`conector:c:${codigo}`, JSON.stringify({ token, expira: segundos ? Date.now() + segundos * 1000 : null }), { expirationTtl: CODIGO_S });
      return devolver({ codigo });
    } catch { return devolver({ erro: "falhou" }); }
  }

  if (p === "/conector/meta/pegar" && req.method === "POST") {
    const { codigo = "" } = await req.json().catch(() => ({}));
    const chave = `conector:c:${codigo}`;
    const dado = HEX48.test(String(codigo)) ? await env.VISITAS.get(chave, "json") : null;
    if (!dado) return Response.json({ erro: "código inválido ou já usado" }, { status: 404 });
    await env.VISITAS.delete(chave); // entrega uma vez só
    return Response.json(dado, { headers: { "cache-control": "no-store" } });
  }
  return new Response("Não encontrado", { status: 404 });
}
