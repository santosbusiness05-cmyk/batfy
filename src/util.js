// Utilidades do Batfy: visita, cookies, IP, hash e envio de eventos à API de Conversões da Meta.
// Visita: cookies próprios (vid, _fbp, _fbc), guardada no KV VISITAS em v:<vid>. CAPI: pixel e token por configuração.
const DIAS_COOKIE = 90;
const TTL_VISITA_S = 60 * 60 * 24 * 30;
export const UTMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const cookie = (nome, valor) =>
  `${nome}=${encodeURIComponent(valor)}; Path=/; Max-Age=${DIAS_COOKIE * 86400}; SameSite=Lax; Secure`;

export const aleatorio = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function cookies(req) {
  const out = {};
  for (const par of (req.headers.get("cookie") || "").split(";")) {
    const i = par.indexOf("=");
    if (i > 0) out[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  }
  return out;
}

export async function sha256(txt) {
  if (!txt) return undefined;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const soDigitos = (s) => (s || "").replace(/\D/g, "");

export function telefoneBR(s) {
  const d = soDigitos(s);
  if (!d) return "";
  return d.startsWith("55") ? d : `55${d}`;
}

export function ipDe(req) {
  return req.headers.get("cf-connecting-ip") || undefined;
}

// Identidade da visita: cookies próprios (first-party) + fbclid -> _fbc.
export function identidade(req, url) {
  const c = cookies(req);
  const agora = Date.now();
  const novos = [];
  let vid = c.vid;
  if (!vid || !/^[a-f0-9]{32}$/.test(vid)) { vid = aleatorio(16); novos.push(cookie("vid", vid)); }
  let fbp = c._fbp;
  if (!fbp) { fbp = `fb.1.${agora}.${Math.floor(Math.random() * 1e10)}`; novos.push(cookie("_fbp", fbp)); }
  let fbc = c._fbc;
  const fbclid = url.searchParams.get("fbclid");
  if (fbclid && (!fbc || !fbc.endsWith(fbclid))) { fbc = `fb.1.${agora}.${fbclid}`; novos.push(cookie("_fbc", fbc)); }
  return { vid, fbp, fbc, novos };
}

export async function lerVisita(env, vid) {
  if (!vid) return null;
  return env.VISITAS.get(`v:${vid}`, "json");
}

export async function guardarVisita(env, vid, dados) {
  if (env.ROBO) return;
  await env.VISITAS.put(`v:${vid}`, JSON.stringify(dados), { expirationTtl: TTL_VISITA_S });
}

export async function capi(env, evento) {
  if (env.ROBO || !env.META_TOKEN || !env.PIXEL_ID) return false; // devolve true só se a Meta aceitou (o rastreio usa)
  const corpo = { data: [evento] };
  if (env.TEST_EVENT_CODE) corpo.test_event_code = env.TEST_EVENT_CODE;
  const v = env.META_API_VERSION || "v25.0";
  const r = await fetch(`https://graph.facebook.com/${v}/${env.PIXEL_ID}/events?access_token=${env.META_TOKEN}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  if (!r.ok) { console.error("capi", evento.event_name, r.status, (await r.text()).slice(0, 300)); return false; }
  console.log("capi ok", evento.event_name, evento.action_source, Object.keys(evento.user_data).join(","));
  return true;
}

export function eventoWeb(nome, eventId, urlOrigem, user, custom) {
  const e = {
    event_name: nome,
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: "website",
    event_source_url: urlOrigem,
    user_data: Object.fromEntries(Object.entries(user).filter(([, v]) => v)),
  };
  if (custom) e.custom_data = custom;
  return e;
}

export async function hmacHex(segredo, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function iguais(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
