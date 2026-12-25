// Batfy: rastreio de vendas e atribuição de anúncios (alternativa à UTMify), num Cloudflare Worker.
// Rotas:
//   POST /api-credentials/orders   vendas no formato da UTMify (cabeçalho x-api-token, criado em Integrações)
//   POST /wh/<id>                  webhook de Cakto, Kiwify, Hotmart, PerfectPay ou TMB (Integrações > Webhooks)
//   GET  /r/v1.js                  script de rastreio para as páginas do cliente
//   POST /r/e                      eventos do script (visita, checkout)
//   /painel/<PAINEL_TOKEN>/...     painel (Resumo, Campanhas, Pedidos, Integrações...)
//   /conector/meta/*, /meta/volta  "Entrar com Facebook" (conector-meta.js)
//   /conector/zernio/*, /whatsapp/volta/<estado>, /whatsapp/evento  WhatsApp em um clique (whatsapp-zernio.js)
//   cron                           gasto da Meta (leitor-meta.js), de hora em hora
import { apiUtmify } from "./rastreio/rotas.js";
import { rotaPainelRastreio } from "./rastreio/painel.js";
import { receberWebhook } from "./rastreio/webhooks.js";
import { servirScript, receberEventoDaPagina } from "./rastreio/script.js";
import { atualizarGasto } from "./rastreio/leitor-meta.js";
import { comMeta } from "./rastreio/conexao-meta.js";
import { rotaConector, voltaDoFacebook } from "./rastreio/conector-meta.js";
import { rotaConectorZernio, voltaDoWhatsapp, receberEventoWhatsapp } from "./rastreio/whatsapp-zernio.js";
import { rotaPagamentos } from "./pagamentos/rotas.js";
import { CSS_PAINEL } from "./funil.js";
import { identidade, lerVisita, guardarVisita, capi, eventoWeb, sha256, aleatorio, ipDe, UTMS, cookies, iguais } from "./util.js";
export { RastreioDB } from "./rastreio/objeto.js"; // Durable Object (SQLite) com pedidos, eventos, webhooks e credenciais

const UTIL = { identidade, lerVisita, guardarVisita, capi, eventoWeb, sha256, aleatorio, ipDe, UTMS, cookies };

export function esc(s) {
  return String(s || "—").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const naoAchei = () => new Response("Não encontrado", { status: 404 });

async function painel(req, env, url) {
  const [, , token = "", sub = ""] = url.pathname.split("/");
  if (!env.PAINEL_TOKEN || !iguais(token, env.PAINEL_TOKEN)) return naoAchei();
  return (await rotaPainelRastreio(req, env, url, token, sub, esc, CSS_PAINEL)) || naoAchei();
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p.startsWith("/painel-estatico/") && env.ASSETS) return env.ASSETS.fetch(req);
      env = await comMeta(env); // perfis da Meta e pixel cadastrados na tela (Integrações) por cima dos segredos
      if (p === "/api-credentials/orders") return await apiUtmify(req, env, ctx, UTIL);
      if (p.startsWith("/wh/")) return await receberWebhook(req, env, url, UTIL);
      if (p === "/r/v1.js") return await servirScript(env);
      if (p === "/r/e") return await receberEventoDaPagina(req, env, ctx);
      if (p.startsWith("/conector/meta/")) return await rotaConector(req, env, url); // central do "Entrar com Facebook"
      if (p === "/meta/volta") return await voltaDoFacebook(req, env, url);
      if (p.startsWith("/conector/zernio/")) return await rotaConectorZernio(req, env, url); // central do WhatsApp
      if (p.startsWith("/whatsapp/volta/")) return await voltaDoWhatsapp(req, env, url);
      if (p === "/whatsapp/evento" && req.method === "POST") return await receberEventoWhatsapp(req, env);
      if (p.startsWith("/api/pagamentos/")) return await rotaPagamentos(req, env, url);
      if (p.startsWith("/painel/")) return await painel(req, env, url);
      if (p.startsWith("/painel-estatico/") && env.ASSETS) return env.ASSETS.fetch(req);
      return naoAchei();
    } catch (err) {
      console.error("erro", p, err && err.message);
      return new Response("Erro interno", { status: 500 });
    }
  },
  // Cron (wrangler: triggers.crons): lê o gasto da Meta dos últimos 3 dias com o token do dono.
  async scheduled(_evento, env, ctx) {
    ctx.waitUntil(comMeta(env).then((e) => atualizarGasto(e)).then((r) => console.log("gasto da Meta", r.ok ? `ok ${r.contas} conta(s) R$ ${r.total}` : r.erro)));
  },
};
