// Gasto da Meta lido pelo próprio Batfy (só LEITURA na API de Marketing).
// Roda no cron do Worker (wrangler: triggers.crons) e pelo botão "Ler agora" da aba Integrações.
// Mesmo formato do POST /painel/<t>/gasto: { dias, anuncios, estrutura } → gravarGasto (gasto.js).
// Token: segredo META_ADS_TOKEN (token de usuário do sistema do Business Manager, permissão ads_read).
// Contas: todas que o token enxerga, ou só as de META_CONTAS ("123,456", sem o act_).
import { gravarGasto } from "./gasto.js";

const BRT_MS = 3 * 3600000;
const diaBR = (ms) => new Date(ms - BRT_MS).toISOString().slice(0, 10);
const maisDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const MAX_CHAMADAS = 900; // limite da Cloudflare: 1000 subrequests por execução

const ACOES = {
  ic: ["initiate_checkout", "omni_initiated_checkout", "offsite_conversion.fb_pixel_initiate_checkout"],
  lpv: ["landing_page_view", "omni_landing_page_view"],
  pix: ["add_payment_info", "offsite_conversion.fb_pixel_add_payment_info"],
  compras_meta: ["offsite_conversion.fb_pixel_purchase", "omni_purchase"],
};
// O primeiro tipo que existir (são sinônimos; somar duplicaria).
function acao(lista, nomes) {
  const por = Object.fromEntries((lista || []).map((a) => [a.action_type, a.value]));
  for (const n of nomes) if (n in por) return Math.trunc(Number(por[n]) || 0);
  return 0;
}
const orcamento = (x) => (x.daily_budget ? { tipo: "diario", cents: Number(x.daily_budget) } : x.lifetime_budget ? { tipo: "total", cents: Number(x.lifetime_budget) } : null);

function cliente(env, f) {
  let chamadas = 0;
  return async function get(caminho, params = {}, token = env.META_ADS_TOKEN) {
    const q = new URLSearchParams({ ...params, access_token: token });
    let url = `https://graph.facebook.com/${env.META_API_VERSION || "v25.0"}/${caminho}?${q}`;
    const out = [];
    while (url) {
      if (++chamadas > MAX_CHAMADAS) throw new Error("muitas chamadas à Meta numa leitura; use META_CONTAS para limitar as contas");
      const r = await f(url);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error((d.error && (d.error.error_user_msg || d.error.message)) || `Meta respondeu ${r.status}`);
      out.push(...(d.data || []));
      url = d.paging && d.paging.next;
    }
    return out;
  };
}

export async function lerDaMeta(env, { desde, agora = Date.now(), fetch: f = fetch } = {}) {
  const get = cliente(env, f);
  const hoje = diaBR(agora);
  const inicio = desde && desde < hoje ? desde : maisDias(hoje, -2);
  // Perfis (Integrações → Anúncios): cada um com o seu token e as contas ligadas. Sem perfis na tela: o segredo META_ADS_TOKEN (+ META_CONTAS).
  const filtroEnv = String(env.META_CONTAS || "").split(/[\s,]+/).map((x) => x.replace(/^act_/, "")).filter(Boolean);
  const perfis = Array.isArray(env.META_PERFIS) && env.META_PERFIS.length ? env.META_PERFIS : [{ token: env.META_ADS_TOKEN, contas: filtroEnv.length ? filtroEnv : null, conhecidas: [] }];
  // falhas.gasto: [{ id, nome, de, ate }] por janela (a mesma conta pode falhar numa janela e ler na outra); falhas.estrutura: [{ id, nome }]
  const dias = {}, anuncios = {}, avisos = [], falhas = { gasto: [], estrutura: [], leram: new Set() };
  const contas = [], jaTem = new Set(), perfisQueFalharam = [];
  for (const p of perfis) {
    let lista;
    try { lista = await get("me/adaccounts", { fields: "name,account_id", limit: 100 }, p.token); }
    catch (e) { if (perfis.length === 1) throw e; avisos.push(`perfil: ${e.message}`); perfisQueFalharam.push(p); continue; }
    const filtro = p.contas ? new Set(p.contas.map(String)) : null;
    for (const c of lista) { const id = String(c.account_id); if ((!filtro || filtro.has(id)) && !jaTem.has(id)) { jaTem.add(id); contas.push({ ...c, token: p.token }); } }
  }
  if (perfisQueFalharam.length === perfis.length) throw new Error(avisos[0] || "nenhum perfil leu");
  // Contas de um perfil que não leu: mantêm o que já estava gravado (ver manterContasQueFalharam).
  const contasPerdidas = perfisQueFalharam.flatMap((p) => (p.conhecidas || []).filter((c) => (!p.contas || p.contas.includes(c.id)) && !jaTem.has(c.id)));
  // Ids de campanha/anúncio que cada conta devolveu (insights, mesmo com gasto zero, e lista de campanhas/anúncios).
  // Registro antigo sem conta_id com id de OUTRA conta que leu no dia não é da conta que falhou.
  const vistos = new Map();
  const visto = (id) => { if (!vistos.has(id)) vistos.set(id, { campanhas: new Set(), anuncios: new Set() }); return vistos.get(id); };
  for (let d0 = inicio; d0 <= hoje; d0 = maisDias(d0, 90)) {
    const d1 = maisDias(d0, 89) < hoje ? maisDias(d0, 89) : hoje; // janelas de 90 dias (limite da API)
    for (const c of contasPerdidas) falhas.gasto.push({ id: c.id, nome: c.nome || "", de: d0, ate: d1 });
    for (const c of contas) {
      let linhas;
      try {
        linhas = await get(`act_${c.account_id}/insights`, {
          level: "ad", time_increment: 1, limit: 500, time_range: JSON.stringify({ since: d0, until: d1 }),
          fields: "campaign_name,campaign_id,adset_name,adset_id,ad_name,ad_id,spend,clicks,inline_link_clicks,impressions,actions,date_start",
        }, c.token);
      } catch (e) { avisos.push(`${c.name || c.account_id}: ${e.message}`); falhas.gasto.push({ id: String(c.account_id), nome: c.name || "", de: d0, ate: d1 }); continue; } // uma conta com problema não derruba as outras
      falhas.leram.add(String(c.account_id));
      const camp = new Map();
      for (const l of linhas) {
        if (l.campaign_id) visto(String(c.account_id)).campanhas.add(String(l.campaign_id));
        if (l.ad_id) visto(String(c.account_id)).anuncios.add(String(l.ad_id));
        const gasto = Number(l.spend) || 0, imp = Math.trunc(Number(l.impressions) || 0);
        if ((gasto <= 0 && imp <= 0) || !(l.date_start >= d0 && l.date_start <= d1)) continue; // só o que é desta janela
        const dia = l.date_start, cl = Math.trunc(Number(l.inline_link_clicks || l.clicks) || 0);
        const extra = Object.fromEntries(Object.entries(ACOES).map(([k, v]) => [k, acao(l.actions, v)]));
        (anuncios[dia] ||= []).push({ conta: c.name || "", conta_id: String(c.account_id), campanha: l.campaign_name, campanha_id: l.campaign_id, conjunto: l.adset_name || "", conjunto_id: l.adset_id || "",
          anuncio: l.ad_name || "", anuncio_id: l.ad_id || "", gasto: Math.round(gasto * 100) / 100, cliques: cl, impressoes: imp, ...extra });
        const k = `${dia}|${l.campaign_id}`;
        const x = camp.get(k) || { dia, conta: c.name || "", conta_id: String(c.account_id), campanha: l.campaign_name, campanha_id: l.campaign_id, gasto: 0, cliques: 0, impressoes: 0 };
        x.gasto += gasto; x.cliques += cl; x.impressoes += imp; camp.set(k, x);
      }
      for (const { dia, ...x } of camp.values()) if (x.gasto > 0) (dias[dia] ||= []).push({ ...x, gasto: Math.round(x.gasto * 100) / 100 });
    }
  }
  // Os últimos 3 dias sempre vão, mesmo vazios (zera um dia em que a campanha foi desligada).
  for (let d = maisDias(hoje, -2) > inicio ? maisDias(hoje, -2) : inicio; d <= hoje; d = maisDias(d, 1)) { dias[d] ||= []; anuncios[d] ||= []; }

  const estrutura = { contas: [], campanhas: [], conjuntos: [], anuncios: [] };
  for (const c of contasPerdidas) falhas.estrutura.push({ id: c.id, nome: c.nome || "" });
  for (const c of contas) {
    const a = `act_${c.account_id}`, conta = c.name || "";
    try {
      const [cs, ss, ads] = [
        await get(`${a}/campaigns`, { fields: "name,status,effective_status,daily_budget,lifetime_budget,objective", limit: 500 }, c.token),
        await get(`${a}/adsets`, { fields: "name,campaign_id,status,effective_status,daily_budget,lifetime_budget", limit: 500 }, c.token),
        await lerAnuncios(get, a, c.token),
      ];
      estrutura.contas.push({ id: c.account_id, nome: conta });
      const conta_id = String(c.account_id);
      for (const x of cs) visto(conta_id).campanhas.add(String(x.id));
      for (const x of ads) visto(conta_id).anuncios.add(String(x.id));
      estrutura.campanhas.push(...cs.map((x) => ({ id: x.id, conta, conta_id, nome: x.name || "", status: x.status, efetivo: x.effective_status, orcamento: orcamento(x), objetivo: x.objective })));
      estrutura.conjuntos.push(...ss.map((x) => ({ id: x.id, campanha_id: x.campaign_id, conta, conta_id, nome: x.name || "", status: x.status, efetivo: x.effective_status, orcamento: orcamento(x) })));
      estrutura.anuncios.push(...ads.map((x) => ({ id: x.id, conjunto_id: x.adset_id, campanha_id: x.campaign_id, conta, conta_id, nome: x.name || "", status: x.status, efetivo: x.effective_status, img: imagemDoCriativo(x.creative) })));
    } catch (e) { avisos.push(`estrutura ${conta || c.account_id}: ${e.message}`); falhas.estrutura.push({ id: String(c.account_id), nome: conta }); }
  }
  const total = Object.values(dias).flat().reduce((s, x) => s + x.gasto, 0);
  return { dias, anuncios, estrutura, falhas, vistos, resumo: { contas: contas.length, desde: inicio, ate: hoje, total: Math.round(total * 100) / 100, avisos, parcial: avisos.length > 0 } };
}

// Anúncios com a imagem do criativo (miniatura 320px; image_url quando é imagem). Se a Meta recusar o campo do criativo,
// lê sem ele: a falta de miniatura não pode derrubar a estrutura.
const CAMPOS_AD = "name,adset_id,campaign_id,status,effective_status";
async function lerAnuncios(get, conta, token) {
  for (const extra of [",creative.thumbnail_width(320).thumbnail_height(320){thumbnail_url,image_url}", ",creative{thumbnail_url,image_url}", ""]) {
    try { return await get(`${conta}/ads`, { fields: CAMPOS_AD + extra, limit: 500 }, token); } catch (e) { if (!extra) throw e; }
  }
}
export function imagemDoCriativo(cr) {
  const u = cr && (cr.image_url || cr.thumbnail_url);
  return typeof u === "string" && /^https:\/\//.test(u) ? u.slice(0, 1500) : "";
}

// Conta que falhou nesta leitura: mantém o que já estava gravado dela (gasto, anúncios e estrutura),
// senão a regravação do dia apagaria o gasto dela e o ROAS sairia inflado.
async function manterContasQueFalharam(env, lido) {
  // Registro com id da conta casa pelo id. Registro antigo sem id casa pelo nome e, para não duplicar com uma conta
  // homônima que leu, só entra se a campanha/anúncio dele não veio na leitura nova (id de campanha e anúncio é único na Meta).
  const daConta = (x, f) => (x.conta_id ? x.conta_id === f.id : x.conta === f.nome);
  const falhasDoDia = (dia) => lido.falhas.gasto.filter((f) => f.de <= dia && dia <= f.ate);
  await Promise.all(Object.keys(lido.dias).map(async (dia) => {
    const fs = falhasDoDia(dia);
    if (!fs.length) return;
    const [g, a] = await Promise.all([env.VISITAS.get(`gasto-meta:${dia}`, "json"), env.VISITAS.get(`gasto-meta-ads:${dia}`, "json")]);
    const falhou = new Set(fs.map((f) => f.id)), vc = new Set(), va = new Set();
    for (const [id, v] of lido.vistos) if (!falhou.has(id)) { v.campanhas.forEach((x) => vc.add(x)); v.anuncios.forEach((x) => va.add(x)); }
    lido.dias[dia].push(...((g && g.campanhas) || []).filter((x) => fs.some((f) => daConta(x, f)) && (x.conta_id || !vc.has(String(x.campanha_id)))));
    (lido.anuncios[dia] ||= []).push(...((a && a.anuncios) || []).filter((x) => fs.some((f) => daConta(x, f)) && (x.conta_id || !va.has(String(x.anuncio_id)))));
  }));
  const fe = lido.falhas.estrutura;
  if (fe.length) {
    const antes = (await env.VISITAS.get("meta:estrutura", "json")) || {};
    lido.estrutura.contas.push(...(antes.contas || []).filter((c) => fe.some((f) => f.id === String(c.id))));
    for (const k of ["campanhas", "conjuntos", "anuncios"]) {
      const novos = new Set(lido.estrutura[k].map((x) => x.id));
      lido.estrutura[k].push(...(antes[k] || []).filter((x) => fe.some((f) => daConta(x, f)) && !novos.has(x.id)));
    }
  }
}

// Lê e grava; anota o resultado em meta:leitura (a aba Integrações mostra). Nunca lança erro (roda no cron).
export async function atualizarGasto(env, opcoes = {}) {
  if (!env.META_ADS_TOKEN) return { ok: false, erro: "falta o segredo META_ADS_TOKEN" };
  let resultado;
  try {
    const lido = await lerDaMeta(env, opcoes);
    await manterContasQueFalharam(env, lido);
    const gravado = await gravarGasto(env, lido);
    const nenhuma = lido.resumo.contas > 0 && lido.falhas.leram.size === 0; // nenhuma conta leu em janela nenhuma
    resultado = gravado.erro ? { ok: false, erro: gravado.erro }
      : nenhuma ? { ok: false, erro: `nenhuma conta leu: ${lido.resumo.avisos[0] || ""}`.slice(0, 300), ...lido.resumo } : { ok: true, ...lido.resumo };
  } catch (e) {
    resultado = { ok: false, erro: String((e && e.message) || e).slice(0, 300) };
  }
  resultado.quando = Date.now();
  await env.VISITAS.put("meta:leitura", JSON.stringify(resultado)).catch(() => {});
  return resultado;
}
