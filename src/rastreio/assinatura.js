// Assinaturas e segredos curtos usados pelos conectores (Facebook e WhatsApp).
const enc = new TextEncoder();

export const aleatorio = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hmac(segredo, texto) {
  const chave = await crypto.subtle.importKey("raw", enc.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", chave, enc.encode(texto)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Comparação em tempo constante.
export function mesmo(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Pacote assinado e com validade, para passar por URL sem gravar nada (ex.: o `state` do Facebook).
const b64 = (s) => btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
export async function selar(segredo, prefixo, dados, validadeMs) {
  const corpo = b64(JSON.stringify({ ...dados, exp: Date.now() + validadeMs }));
  return `${corpo}.${await hmac(segredo, `${prefixo}.${corpo}`)}`;
}
export async function abrirSelo(segredo, prefixo, selo) {
  const [corpo, sig, sobra] = String(selo || "").split(".");
  if (!corpo || !sig || sobra !== undefined || corpo.length > 2000) return null;
  if (!mesmo(sig, await hmac(segredo, `${prefixo}.${corpo}`))) return null;
  try { const d = JSON.parse(deB64(corpo)); return d && d.exp > Date.now() ? d : null; } catch { return null; }
}

// Cookie que prende a volta de uma conexão ao navegador que a começou (sem ele, quem tivesse o `estado`
// receberia o redirecionamento para o painel, que leva o token na URL).
export const cookieDeVolta = (nome, valor, caminho, segundos) => `${nome}=${valor}; Path=${caminho}; HttpOnly; Secure; SameSite=Lax; Max-Age=${segundos}`;
export function lerCookie(req, nome) {
  for (const parte of (req.headers.get("cookie") || "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim();
  }
  return "";
}

// Origin do pedido é deste mesmo host? (Origin inválido = não.)
export function origemOk(req, url) {
  const o = req.headers.get("origin");
  if (!o) return true;
  if (o === "null") return false;
  try { return new URL(o).host === url.host; } catch { return false; }
}
