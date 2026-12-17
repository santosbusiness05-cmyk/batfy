// Aba Integrações → Testes (como o "Testar página" e o teste de evento da UTMify):
//   POST /painel/<t>/testar-pagina  { url }        — abre a página e confere o script do Batfy, o pixel da Meta e os links de checkout
//   POST /painel/<t>/testar-evento  { codigo }     — manda um PageView de teste à API de Conversões com o test_event_code
// Resultado volta para a aba Testes pelo KV "teste:ultimo" (curto, 10 min), sem guardar a página.
import { CHECKOUTS } from "./script.js";

const LIMITE_BYTES = 1_500_000;
const CK = new RegExp(`^https?://([a-z0-9-]+\\.)*(${CHECKOUTS})(/|$)`, "i");
const CHAVE = "teste:ultimo";

function origemOk(req, url) {
  const o = req.headers.get("origin");
  return !o || (o !== "null" && new URL(o).host === url.host);
}

// Só páginas públicas http(s); nada de IP, localhost ou porta estranha.
export function urlPublica(txt) {
  let u;
  try { u = new URL(String(txt || "").trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (u.port && !["80", "443"].includes(u.port)) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|lan)$/.test(h)) return null;
  return u;
}

async function lerTexto(r) {
  const leitor = r.body && r.body.getReader ? r.body.getReader() : null;
  if (!leitor) return (await r.text()).slice(0, LIMITE_BYTES);
  const partes = []; let n = 0;
  while (n < LIMITE_BYTES) { const { done, value } = await leitor.read(); if (done) break; partes.push(value); n += value.length; }
  leitor.cancel().catch(() => {});
  const tudo = new Uint8Array(n); let i = 0;
  for (const p of partes) { tudo.set(p, i); i += p.length; }
  return new TextDecoder().decode(tudo);
}

// Analisa o HTML: script do Batfy (deste endereço), pixel da Meta, links de checkout.
export function analisarPagina(html, origemBatfy) {
  const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]);
  const doBatfy = scripts.filter((s) => /\/r\/v1\.js(\?|$)/.test(s));
  const desteBatfy = doBatfy.some((s) => { try { return new URL(s, "https://x.invalid").origin === origemBatfy; } catch { return false; } });
  const pixel = /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(\s*["']init["']/i.test(html);
  const links = [...html.matchAll(/<a[^>]+href=["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  const checkouts = [...new Set(links.filter((l) => CK.test(l)).map((l) => new URL(l).hostname))];
  return { scriptBatfy: desteBatfy ? "ok" : doBatfy.length ? "outro" : "falta", pixel, checkouts, nLinksCheckout: links.filter((l) => CK.test(l)).length };
}

export async function testarPagina(req, env, url, base, buscar = fetch) {
  if (!origemOk(req, url)) return new Response("origem inválida", { status: 403 });
  const f = await req.formData();
  const alvo = urlPublica(f.get("url"));
  let res;
  if (!alvo) res = { tipo: "pagina", ok: false, erro: "Endereço inválido: use o link público da página (https://...)." };
  else {
    try {
      const r = await buscar(alvo.href, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Batfy teste de pagina)", accept: "text/html" }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) res = { tipo: "pagina", ok: false, url: alvo.href, erro: `A página respondeu ${r.status}.` };
      else res = { tipo: "pagina", ok: true, url: alvo.href, ...analisarPagina(await lerTexto(r), url.origin) };
    } catch (e) { res = { tipo: "pagina", ok: false, url: alvo.href, erro: `Não abriu: ${String(e && e.message || e).slice(0, 120)}` }; }
  }
  await env.VISITAS.put(CHAVE, JSON.stringify({ ...res, quando: Date.now() }), { expirationTtl: 600 });
  return new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=testes` } });
}

export async function testarEvento(req, env, url, base, enviar = mandar) {
  if (!origemOk(req, url)) return new Response("origem inválida", { status: 403 });
  const f = await req.formData();
  const codigo = String(f.get("codigo") || "").trim();
  let res;
  if (!env.PIXEL_ID || !env.META_TOKEN) res = { tipo: "evento", ok: false, erro: "Falta configurar PIXEL_ID e META_TOKEN." };
  else if (!/^TEST[A-Z0-9]{2,20}$/i.test(codigo)) res = { tipo: "evento", ok: false, erro: "Código de teste inválido (Gerenciador de Eventos → Eventos de teste, começa com TEST)." };
  else {
    const evento = { event_name: "PageView", event_time: Math.floor(Date.now() / 1000), event_id: `teste-${crypto.randomUUID().slice(0, 12)}`,
      action_source: "website", event_source_url: url.origin, user_data: { client_user_agent: req.headers.get("user-agent") || "Batfy", client_ip_address: req.headers.get("cf-connecting-ip") || undefined } };
    if (!evento.user_data.client_ip_address) delete evento.user_data.client_ip_address;
    res = { tipo: "evento", ...(await enviar(env, evento, codigo)) };
  }
  await env.VISITAS.put(CHAVE, JSON.stringify({ ...res, quando: Date.now() }), { expirationTtl: 600 });
  return new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=testes` } });
}

async function mandar(env, evento, codigo) {
  const v = env.META_API_VERSION || "v25.0";
  try {
    const r = await fetch(`https://graph.facebook.com/${v}/${env.PIXEL_ID}/events?access_token=${env.META_TOKEN}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: [evento], test_event_code: codigo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, erro: `A Meta recusou: ${String((j.error && j.error.message) || r.status).slice(0, 200)}` };
    return { ok: true, recebidos: j.events_received || 0 };
  } catch (e) { return { ok: false, erro: `Falhou: ${String(e && e.message || e).slice(0, 120)}` }; }
}

export const lerUltimoTeste = (env) => env.VISITAS.get(CHAVE, "json").catch(() => null);

// Pedaço HTML da aba Testes.
export function htmlTestes(ultimo, { base, esc, env }) {
  const sel = (ok, t) => `<span class="selo ${ok ? "ok" : "neg"}">${t}</span>`;
  let res = "";
  if (ultimo && ultimo.tipo === "pagina") {
    res = !ultimo.ok ? `<p class="ig-erro">${esc(ultimo.erro)}</p>` : `<div class="tw"><table><tbody>
<tr><td>Página</td><td>${esc(ultimo.url)}</td></tr>
<tr><td>Script do Batfy</td><td>${ultimo.scriptBatfy === "ok" ? sel(1, "instalado") : ultimo.scriptBatfy === "outro" ? sel(0, "é de outro endereço do Batfy") : sel(0, "não achei")}</td></tr>
<tr><td>Pixel da Meta no navegador</td><td>${ultimo.pixel ? sel(1, "achei") : `<span class="selo off">não achei</span> ${env.PIXEL_ID ? "(ligue “Disparar também o pixel no navegador” na aba Pixel, se quiser)" : ""}`}</td></tr>
<tr><td>Links de checkout</td><td>${ultimo.nLinksCheckout ? `${ultimo.nLinksCheckout} link(s): ${ultimo.checkouts.map(esc).join(", ")}` : `<span class="selo off">nenhum no HTML</span> (botão montado por JavaScript também é decorado pelo script)`}</td></tr>
</tbody></table></div>`;
  } else if (ultimo && ultimo.tipo === "evento") {
    res = ultimo.ok ? `<p>${sel(1, "A Meta recebeu")} ${ultimo.recebidos} evento(s). Confira em Gerenciador de Eventos → Eventos de teste.</p>` : `<p class="ig-erro">${esc(ultimo.erro)}</p>`;
  }
  return `<section class="ig-cartao"><header class="ig-cab"><h2>Testar página</h2></header><div class="ig-corpo">
<form method="post" action="${base}/testar-pagina"><label class="ig-campo"><span>Link da página de vendas</span><input class="ig-input" name="url" type="url" required placeholder="https://sua-pagina.exemplo/oferta"></label>
<div class="ig-acoes"><button class="ig-btn" type="submit">Testar</button></div></form>
<form method="post" action="${base}/testar-evento"><label class="ig-campo"><span>Mandar evento de teste à Meta (código do Gerenciador de Eventos → Eventos de teste)</span><input class="ig-input" name="codigo" required placeholder="TEST12345"></label>
<div class="ig-acoes"><button class="ig-btn" type="submit">Mandar PageView de teste</button></div></form>
${res}</div></section>`;
}
