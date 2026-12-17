// Script de rastreio para as páginas do cliente (igual ao "Script de UTMs" da UTMify, mais o elo da visita):
//   <script src="https://<batfy>/r/v1.js" async></script>
// No navegador: cria o visitante (cookie bf_vid, 32 hex), guarda as UTMs da entrada (último toque), cria _fbp/_fbc,
// avisa o Batfy da visita (POST /r/e, sendBeacon) e põe sck=bc_<vid> + UTMs em todo link de checkout.
// Clique num link de checkout = evento "checkout" (Checkout iniciado no funil).
// No servidor (/r/e): grava a visita no KV (v:<vid>) e soma os contadores do funil (cont:<dia>:...).
import { contar, chaveAd, diaBR, ehRobo } from "../funil.js";
import { ehMeta } from "./resumo.js";
import { PADRAO, lerConfig, EVENTO_META } from "./pixel.js";
import { sha256, telefoneParaHash } from "./pedido.js";
import { capi } from "../util.js";

const VID = /^[a-f0-9]{32}$/;
const EVENTOS = new Set(["pageview", "checkout", "lead", "addtocart"]);
const EID = /^[a-z]+-[a-f0-9]{12}$/;
const FBP = /^fb\.\d\.\d{1,13}\.\d{1,20}$/;
const FBC = /^fb\.\d\.\d{1,13}\.[\w-]{1,280}$/;
export const LEADS_POR_IP_HORA = 5;
const UTMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const MAX_CORPO = 8 * 1024;
const TTL_VISITA_S = 60 * 60 * 24 * 30;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "content-type" };

// Domínios de checkout reconhecidos sozinhos. Outro link: marcar com data-batfy no <a>.
export const CHECKOUTS = "pay\\.cakto\\.com\\.br|cakto\\.com\\.br|kiwify\\.com\\.br|kiwify\\.app|pay\\.hotmart\\.com|go\\.hotmart\\.com|hotmart\\.com|perfectpay\\.com\\.br|tmbeducacao\\.com\\.br|kirvano\\.com|eduzz\\.com|braip\\.com|monetizze\\.com\\.br|lastlink\\.com|ticto\\.com\\.br|greenn\\.com\\.br|hubla\\.com";

// Parte da configuração do Pixel que vai para o navegador (eventos ligados, regras, pixel no navegador).
function cfgDoNavegador(cfg, pixelId) {
  return { ev: cfg.eventos, nav: !!(cfg.navegador && pixelId), px: cfg.navegador && pixelId ? String(pixelId) : "", r: cfg.regras };
}

export function montarScript(cfg = PADRAO, pixelId = "") {
  return `(function(){"use strict";
var s=document.currentScript;if(!s||window.__batfy)return;window.__batfy=1;
var BASE=new URL(s.src).origin,UTMS=${JSON.stringify(UTMS)},CK=new RegExp(${JSON.stringify("(^|\\.)(" + CHECKOUTS + ")$")},"i"),CFG=${JSON.stringify(cfgDoNavegador(cfg, pixelId))};
var NOME={pageview:"PageView",lead:"Lead",addtocart:"AddToCart",checkout:"InitiateCheckout"},CHAVE={pageview:"pageview",lead:"lead",addtocart:"addtocart",checkout:"ic"};
function lc(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):""}
function sc(n,v){document.cookie=n+"="+encodeURIComponent(v)+"; Path=/; Max-Age=7776000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}
function ls(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}}
function hex(n){var a=new Uint8Array(n||16);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return("0"+b.toString(16)).slice(-2)}).join("")}
var vid=lc("bf_vid")||ls("bf_vid")||"";if(!/^[a-f0-9]{32}$/.test(vid))vid=hex();sc("bf_vid",vid);ls("bf_vid",vid);
var q=new URLSearchParams(location.search),utm={},tem=0;
UTMS.forEach(function(k){var v=q.get(k);if(v){utm[k]=v.slice(0,300);tem=1}});
if(tem)ls("bf_utm",JSON.stringify(utm));else{try{utm=JSON.parse(ls("bf_utm")||"{}")||{}}catch(e){utm={}}}
var agora=Date.now(),fbc=lc("_fbc"),fbclid=q.get("fbclid");
if(fbclid&&!(fbc&&fbc.slice(-fbclid.length)===fbclid)){fbc="fb.1."+agora+"."+fbclid;sc("_fbc",fbc)}
var fbp=lc("_fbp");if(!fbp){fbp="fb.1."+agora+"."+Math.floor(Math.random()*1e10);sc("_fbp",fbp)}
var MEU=0;if(CFG.nav&&!window.fbq){MEU=1;!function(f,b,e,v,n,t,x){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;x=b.getElementsByTagName(e)[0];x&&x.parentNode?x.parentNode.insertBefore(t,x):b.head&&b.head.appendChild(t)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");window.fbq("init",CFG.px,{external_id:vid})}
function enviar(e,extra){var id=e+"-"+hex(6),o={v:vid,e:e,id:id,u:location.href.slice(0,500),r:document.referrer.slice(0,300),utm:utm,fbp:fbp,fbc:fbc||""};
if(extra)for(var k in extra)o[k]=extra[k];var c=JSON.stringify(o),foi=0;
try{foi=navigator.sendBeacon&&navigator.sendBeacon(BASE+"/r/e",new Blob([c],{type:"text/plain"}))}catch(x){}
if(!foi)try{fetch(BASE+"/r/e",{method:"POST",body:c,keepalive:true,mode:"no-cors"})}catch(x){}
if(MEU&&CFG.ev[CHAVE[e]]&&window.fbq)try{window.fbq("trackSingle",CFG.px,NOME[e],{},{eventID:id})}catch(x){}}
function ehCheckout(a){try{return a.hasAttribute("data-batfy")||CK.test(new URL(a.href,location.href).hostname)}catch(e){return false}}
function decorar(a){if(!a||!a.href||!ehCheckout(a))return;try{var u=new URL(a.href,location.href);u.searchParams.set("sck","bc_"+vid);
UTMS.forEach(function(k){if(utm[k]&&!u.searchParams.get(k))u.searchParams.set(k,utm[k])});a.href=u.toString()}catch(e){}}
function tudo(r){var l=(r||document).querySelectorAll?(r||document).querySelectorAll("a[href]"):[];for(var i=0;i<l.length;i++)decorar(l[i])}
function palavra(el){var b=el.closest&&el.closest("a,button,[role=button],input[type=submit],input[type=button]");return !!b&&/(^|\\s)(comprar|compre|garantir|garanta|quero|finalizar|assinar|inscrever)/i.test(String(b.textContent||b.value||"").slice(0,80))}
function casa(el,rs){for(var i=0;i<(rs||[]).length;i++){var r=rs[i];try{
if(r.tipo==="css"&&el.closest&&el.closest(r.valor))return 1;
var alvo=el.closest&&el.closest("a,button,[role=button],input[type=submit],input[type=button]");
if(r.tipo==="texto"&&alvo&&String(alvo.textContent||alvo.value||"").slice(0,200).toLowerCase().indexOf(r.valor.toLowerCase())>=0)return 1;
var a=el.closest?el.closest("a[href]"):null;if(r.tipo==="url"&&a&&String(a.href).indexOf(r.valor)>=0)return 1}catch(x){}}return 0}
document.addEventListener("click",function(ev){var t=ev.target;if(!t)return;var a=t.closest?t.closest("a[href]"):null;
if(a&&ehCheckout(a)){decorar(a);if(CFG.r.icAuto!==false)enviar("checkout");return}
if(casa(t,CFG.r.ic)||(CFG.r.icPalavras&&palavra(t))){enviar("checkout");return}
if(CFG.ev.addtocart&&casa(t,CFG.r.addtocart))enviar("addtocart")},true);
function lead(em,ph){if(em||ph)enviar("lead",{em:String(em||"").slice(0,200),ph:String(ph||"").slice(0,40)})}
document.addEventListener("submit",function(ev){var f=ev.target;if(!CFG.ev.lead||!f||!f.querySelectorAll)return;var em="",ph="",l=f.querySelectorAll("input");
for(var i=0;i<l.length;i++){var x=l[i],n=((x.name||"")+" "+(x.id||"")+" "+(x.type||"")).toLowerCase(),v=String(x.value||"").trim();if(!v||x.type==="hidden"||x.type==="password")continue;
if(!em&&(x.type==="email"||/mail/.test(n))&&v.indexOf("@")>0)em=v;else if(!ph&&(x.type==="tel"||/phone|\\btel\\b|telefone|whats|celular|fone/.test(n)))ph=v}lead(em,ph)},true);
enviar("pageview");
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){tudo()});else tudo();
if(window.MutationObserver)new MutationObserver(function(m){m.forEach(function(x){x.addedNodes&&x.addedNodes.forEach(function(n){if(n.nodeType===1){if(n.matches&&n.matches("a[href]"))decorar(n);tudo(n)}})})}).observe(document.documentElement,{childList:true,subtree:true});
window.batfy={vid:vid,checkout:function(){enviar("checkout")},carrinho:function(){enviar("addtocart")},lead:lead,decorar:decorar};
})();`;
}
export const SCRIPT_V1 = montarScript();

export async function servirScript(env = {}) {
  const cfg = env.VISITAS ? await lerConfig(env) : PADRAO;
  return new Response(montarScript(cfg, env.PIXEL_ID), { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", ...CORS } });
}

const vazio = (status = 204) => new Response(null, { status, headers: CORS });

// POST /r/e — corpo { v, e, id, u, r, utm, fbp, fbc, em?, ph? } (texto, sem preflight). Sempre responde 204 (o navegador não lê).
// e: pageview | checkout | lead | addtocart. Com o pixel configurado, o evento vai à API de Conversões com o mesmo id
// que o navegador usou (a Meta junta os dois e conta uma vez).
export async function receberEventoDaPagina(req, env, ctx) {
  if (req.method === "OPTIONS") return vazio();
  if (req.method !== "POST") return vazio(405);
  if (ehRobo(req)) return vazio();
  const cru = await req.text();
  if (cru.length > MAX_CORPO) return vazio(413);
  let d;
  try { d = JSON.parse(cru); } catch { return vazio(400); }
  if (!d || !VID.test(String(d.v || "")) || !EVENTOS.has(d.e)) return vazio(400);
  // /r/e é público: Lead (que liga venda pelo e-mail e vai à Meta) tem limite por IP, para POST forjado não sequestrar venda nem inundar a Meta.
  const ipReq = req.headers.get("cf-connecting-ip") || "";
  if (d.e === "lead" && ipReq) {
    const rl = `rl:lead:${ipReq}:${Math.floor(Date.now() / 3600000)}`;
    const n = Number(await env.VISITAS.get(rl)) || 0;
    if (n >= LEADS_POR_IP_HORA) return vazio();
    await env.VISITAS.put(rl, String(n + 1), { expirationTtl: 3700 });
  }
  const chave = `v:${d.v}`;
  const antes = (await env.VISITAS.get(chave, "json")) || {};
  const utms = {};
  for (const k of UTMS) if (d.utm && typeof d.utm[k] === "string" && d.utm[k].trim()) utms[k] = d.utm[k].trim().slice(0, 300);
  const dia = diaBR();
  const texto = (x, n) => (typeof x === "string" && x ? x.slice(0, n) : null);
  const visita = {
    ...antes,
    utms: Object.keys(utms).length ? utms : antes.utms || null, // último toque com UTM
    fbp: (FBP.test(String(d.fbp || "")) ? d.fbp : null) || antes.fbp || null,
    fbc: (FBC.test(String(d.fbc || "")) ? d.fbc.slice(0, 300) : null) || antes.fbc || null,
    ip: req.headers.get("cf-connecting-ip") || antes.ip || null,
    ua: (req.headers.get("user-agent") || "").slice(0, 400) || antes.ua || null,
    url: (/^https?:\/\//.test(String(d.u || "")) ? d.u.slice(0, 500) : null) || antes.url || null,
    ts: Date.now(),
  };
  // Funil "de anúncio" = só visita da Meta, mesma regra das vendas (ehMeta); utm_content de outra fonte não entra.
  const ad = ehMeta(visita.utms) ? chaveAd(visita.utms.utm_content) : null;
  const contas = [];
  // Cada visitante conta uma vez por dia em cada etapa (recarregar a página não infla o funil).
  if (d.e === "pageview" && antes.diaPessoa !== dia) { visita.diaPessoa = dia; contas.push("pessoas", ad && `${ad}|pessoas`); }
  if (d.e === "checkout" && antes.diaCheckout !== dia) { visita.diaCheckout = dia; contas.push("checkout", ad && `${ad}|checkout`); }
  if (d.e === "lead") {
    // E-mail/telefone do formulário: só o hash fica, e serve para casar a venda que chegar sem o sck.
    const em = typeof d.em === "string" && d.em.includes("@") ? await sha256(d.em.trim().toLowerCase()) : null;
    const tel = telefoneParaHash(typeof d.ph === "string" ? d.ph : ""), ph = tel ? await sha256(tel) : null;
    if (em) visita.em = em;
    if (ph) visita.ph = ph;
    await Promise.all([em && env.VISITAS.put(`lead:em:${em}`, d.v, { expirationTtl: TTL_VISITA_S }), ph && env.VISITAS.put(`lead:ph:${ph}`, d.v, { expirationTtl: TTL_VISITA_S })]);
    if (antes.diaLead !== dia) { visita.diaLead = dia; contas.push("lead"); }
  }
  if (d.e === "addtocart" && antes.diaCarrinho !== dia) { visita.diaCarrinho = dia; contas.push("carrinho"); }
  await env.VISITAS.put(chave, JSON.stringify(visita), { expirationTtl: TTL_VISITA_S });
  if (contas.length) await contar(env, ...contas);
  const envio = mandarAMeta(env, d, visita).catch((e) => console.error("capi página", e && e.message));
  if (ctx && ctx.waitUntil) ctx.waitUntil(envio); else await envio;
  return vazio();
}

// Evento da página → API de Conversões (se o evento estiver ligado na aba Pixel e houver pixel + token).
export async function mandarAMeta(env, d, visita, enviar = capi) {
  if (!env.META_TOKEN || !env.PIXEL_ID) return false;
  const cfg = await lerConfig(env);
  if (!cfg.eventos[d.e === "checkout" ? "ic" : d.e]) return false;
  const user = { client_user_agent: visita.ua || undefined, fbp: visita.fbp || undefined, fbc: visita.fbc || undefined, external_id: [await sha256(d.v)] };
  if (cfg.compra.ip !== "nenhum" && visita.ip) user.client_ip_address = visita.ip;
  if (visita.em) user.em = [visita.em];
  if (visita.ph) user.ph = [visita.ph];
  const evento = {
    event_name: EVENTO_META(d.e), event_time: Math.floor(Date.now() / 1000), event_id: EID.test(String(d.id || "")) ? d.id : `${d.e}-${d.v.slice(0, 12)}-${Date.now()}`,
    action_source: "website", event_source_url: (typeof d.u === "string" && /^https?:\/\//.test(d.u) ? d.u.slice(0, 500) : visita.url) || undefined,
    user_data: Object.fromEntries(Object.entries(user).filter(([, v]) => v)),
  };
  if (visita.utms) evento.custom_data = { ...visita.utms };
  // Como na Compra (compra.js): "website" exige navegador e URL; faltou um, vai como evento do sistema.
  if (!evento.event_source_url || !user.client_user_agent) { evento.action_source = "system_generated"; delete evento.event_source_url; }
  return enviar(env, evento);
}
