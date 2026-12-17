// Conectar a Meta pela tela, no desenho da UTMify (Integrações → Anúncios e Pixel).
// Perfis: cada perfil é um token (usuário do sistema de um Business Manager). Dá para ter vários perfis; cada um mostra
// as contas de anúncio que enxerga, agrupadas por BM, com "Ativar todas" e um interruptor por conta.
// Pixel: ID do pixel + token da API de Conversões, cadastrados pela tela (no lugar de PIXEL_ID e META_TOKEN).
// KV: meta:perfis = [{ id, token, nome, fbId, quando, contas: [{ id, nome, status, bm }], ligadas: null (todas) | [ids] }]
//     pixel:meta  = { nome, pixelId, token, quando }
// Os segredos antigos (META_ADS_TOKEN, PIXEL_ID, META_TOKEN) continuam valendo: o token do servidor aparece como um perfil.
// Tokens nunca voltam para a tela (só os 4 últimos caracteres).
//   POST /painel/<t>/meta-conexao  acao = adicionar | remover | atualizar | contas | pixel-remover
import { origemOk } from "./assinatura.js";
const KV_PERFIS = "meta:perfis";
const KV_PIXEL = "pixel:meta";
const SERVIDOR = "servidor";
const TOKEN_OK = /^[A-Za-z0-9_\-|.]{20,1000}$/;
const MAX_PERFIS = 10;

// O segredo original (comMeta troca META_ADS_TOKEN pelo token do primeiro perfil e guarda o original aqui).
const tokenDoServidor = (env) => ("META_ADS_TOKEN_SERVIDOR" in env ? env.META_ADS_TOKEN_SERVIDOR : env.META_ADS_TOKEN) || "";
export async function lerPerfis(env) {
  let lista = await env.VISITAS.get(KV_PERFIS, "json").catch(() => null);
  if (!Array.isArray(lista)) {
    // conexão de um perfil só (versão de 17/12) vira o primeiro perfil
    const [c, k] = await Promise.all([env.VISITAS.get("meta:conexao", "json").catch(() => null), env.VISITAS.get("meta:contas", "json").catch(() => null)]);
    lista = c && c.token ? [{ id: "p1", token: c.token, nome: c.nome, fbId: c.id, quando: c.quando, contas: (k && k.lista) || [], ligadas: k && Array.isArray(k.ligadas) ? k.ligadas : null }] : [];
  }
  const perfis = lista.filter((p) => p && p.id && (p.token || p.id === SERVIDOR)).map((p) => ({ ...p, contas: Array.isArray(p.contas) ? p.contas : [], ligadas: Array.isArray(p.ligadas) ? p.ligadas : null }));
  const segredo = tokenDoServidor(env), srv = perfis.find((p) => p.id === SERVIDOR);
  if (srv) { if (segredo) srv.token = segredo; else perfis.splice(perfis.indexOf(srv), 1); }
  else if (segredo) perfis.unshift({ id: SERVIDOR, token: segredo, nome: "Token do servidor", contas: [], ligadas: null });
  return perfis;
}
export async function gravarPerfis(env, perfis) {
  // o token do servidor não vai para o KV (já está no segredo)
  await env.VISITAS.put(KV_PERFIS, JSON.stringify(perfis.map((p) => (p.id === SERVIDOR ? { ...p, token: undefined } : p))));
}
export async function lerPixel(env) {
  const p = await env.VISITAS.get(KV_PIXEL, "json").catch(() => null);
  return p && p.pixelId && p.token ? p : null;
}

// env com os perfis e o pixel da tela por cima dos segredos. Usado em todas as rotas e no cron.
//   META_PERFIS = [{ token, contas: null | [ids], conhecidas: [{ id, nome }] }]  (leitor-meta.js lê um por um)
//   META_TOKEN_POR_CONTA = { idDaConta: token }  (pausar e mudar orçamento usam o token do perfil dono da conta)
export async function comMeta(env) {
  if (!env || !env.VISITAS) return env;
  const [perfis, pixel] = await Promise.all([lerPerfis(env), lerPixel(env)]);
  const extra = {};
  const ativos = perfis.filter((p) => p.token && !(p.ligadas && !p.ligadas.length));
  if (perfis.some((p) => p.id !== SERVIDOR) || perfis.some((p) => p.ligadas)) {
    const filtroSrv = String(env.META_CONTAS || "").split(/[\s,]+/).map((x) => x.replace(/^act_/, "")).filter(Boolean);
    extra.META_PERFIS = ativos.map((p) => ({ token: p.token, contas: p.ligadas || (p.id === SERVIDOR && filtroSrv.length ? filtroSrv : null), conhecidas: p.contas.map((c) => ({ id: c.id, nome: c.nome })) }));
    extra.META_ADS_TOKEN_SERVIDOR = tokenDoServidor(env);
    extra.META_ADS_TOKEN = ativos.length ? ativos[0].token : undefined;
    const porConta = {};
    for (const p of ativos) for (const c of p.contas) if (!porConta[c.id]) porConta[c.id] = p.token;
    extra.META_TOKEN_POR_CONTA = porConta;
  }
  if (pixel) { extra.PIXEL_ID = pixel.pixelId; extra.META_TOKEN = pixel.token; }
  return Object.keys(extra).length ? { ...env, ...extra } : env;
}

export async function graph(env, token, caminho, params, f) {
  const q = new URLSearchParams({ ...params, access_token: token });
  let url = `https://graph.facebook.com/${env.META_API_VERSION || "v25.0"}/${caminho}?${q}`;
  const out = [];
  for (let i = 0; url && i < 10; i++) {
    const r = await f(url);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw new Error((d.error && (d.error.error_user_msg || d.error.message)) || `Meta respondeu ${r.status}`);
    if (!Array.isArray(d.data)) return d;
    out.push(...d.data);
    url = d.paging && d.paging.next;
  }
  return out;
}
const STATUS_CONTA = { 1: "Ativa", 2: "Desativada", 3: "Pendente de pagamento", 7: "Em análise", 9: "Em período de carência", 101: "Fechada" };
export async function lerContas(env, token, f) {
  const lista = await graph(env, token, "me/adaccounts", { fields: "name,account_id,account_status,business{id,name}", limit: 200 }, f);
  return lista.slice(0, 300).map((c) => ({ id: String(c.account_id), nome: String(c.name || c.account_id).slice(0, 120), status: STATUS_CONTA[c.account_status] || "—",
    bm: c.business && c.business.name ? String(c.business.name).slice(0, 120) : "" }));
}

// Campos do pixel no formulário da aba Pixel (pixel_nome, pixel_id, pixel_token). Devolve uma mensagem de erro ou null.
export async function salvarPixelDoForm(f, env, buscar = fetch) {
  if (!f.has("pixel_id")) return null;
  const atual = await lerPixel(env);
  const tokenNovo = String(f.get("pixel_token") || "").trim(), idDigitado = String(f.get("pixel_id") || "").trim();
  const nome = String(f.get("pixel_nome") || "").trim().slice(0, 80) || "Pixel da Meta";
  // ID vazio = mantém o atual (a tela não mostra o ID inteiro)
  const pixelId = idDigitado || (atual && atual.pixelId) || (tokenNovo ? String(env.PIXEL_ID || "") : "");
  if (!pixelId && !tokenNovo) return null; // formulário só das regras
  if (!/^\d{6,20}$/.test(pixelId)) return "O ID do pixel tem só números (de 6 a 20).";
  if (!tokenNovo) {
    if (atual && atual.pixelId === pixelId) { if (nome !== atual.nome) await env.VISITAS.put(KV_PIXEL, JSON.stringify({ ...atual, nome })); return null; }
    if (!atual && pixelId === String(env.PIXEL_ID || "")) return null; // pixel do servidor, sem mudança
  }
  const token = tokenNovo || (atual && atual.token) || "";
  if (!TOKEN_OK.test(token)) return "Cole o token da API de Conversões (Gerenciador de Eventos → Configurações → Gerar token de acesso).";
  try { await graph(env, token, pixelId, { fields: "id,name" }, buscar); }
  catch (e) { return `A Meta recusou o pixel ou o token: ${(e && e.message) || "erro"}`; }
  await env.VISITAS.put(KV_PIXEL, JSON.stringify({ nome, pixelId, token, quando: Date.now() }));
  return null;
}

// Perfil novo a partir de um token (colado na tela ou vindo do "Entrar com Facebook").
// extra = { via: "facebook", expira } — o mesmo usuário do Facebook entrando de novo só troca o token (reconectar).
// Devolve a mensagem de erro, ou null.
export async function adicionarPerfil(env, token, buscar = fetch, extra = {}) {
  const perfis = await lerPerfis(env);
  if (perfis.some((p) => p.token === token)) return "Esse token já está conectado.";
  let eu, contas;
  try { [eu, contas] = await Promise.all([graph(env, token, "me", { fields: "id,name" }, buscar), lerContas(env, token, buscar)]); }
  catch (e) { return `A Meta recusou o token: ${(e && e.message) || "erro"}`; }
  if (!contas.length) return extra.via ? "Essa conta do Facebook não enxerga nenhuma conta de anúncio." : "O token funciona, mas não enxerga nenhuma conta de anúncio. Dê acesso às contas ao usuário do sistema.";
  const fbId = String(eu.id || ""), nome = String(eu.name || "Perfil").slice(0, 120);
  const mesmo = extra.via ? perfis.find((p) => p.via === extra.via && p.fbId === fbId) : null;
  if (mesmo) {
    const ids = new Set(contas.map((c) => c.id));
    Object.assign(mesmo, { token, nome, quando: Date.now(), contas, ligadas: mesmo.ligadas ? mesmo.ligadas.filter((x) => ids.has(x)) : null, ...extra });
  } else {
    if (perfis.length >= MAX_PERFIS) return `No máximo ${MAX_PERFIS} perfis.`;
    perfis.push({ id: crypto.randomUUID().slice(0, 8), token, nome, fbId, quando: Date.now(), contas, ligadas: null, ...extra });
  }
  await gravarPerfis(env, perfis);
  return null;
}

export async function salvarConexaoMeta(req, env, url, base, util = {}) {
  if (!origemOk(req, url)) return new Response("origem inválida", { status: 403 });
  const f = await req.formData();
  const acao = String(f.get("acao") || "");
  const buscar = util.fetch || fetch;
  const json = (req.headers.get("accept") || "").includes("application/json");
  const aba = acao === "pixel-remover" ? "pixel" : "anuncios";
  const volta = (q) => (json ? Response.json({ ok: true }) : new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=${aba}&${q}` } }));
  const erro = (msg) => (json ? Response.json({ erro: msg }, { status: 400 }) : new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=${aba}&meta_erro=${encodeURIComponent(String(msg).slice(0, 160))}` } }));
  const perfis = await lerPerfis(env);
  const perfil = perfis.find((p) => p.id === String(f.get("perfil") || ""));

  if (acao === "adicionar") {
    const token = String(f.get("token") || "").trim();
    if (!TOKEN_OK.test(token)) return erro("Esse texto não parece um token da Meta. Copie o token inteiro (começa com EAA).");
    const falha = await adicionarPerfil(env, token, buscar);
    return falha ? erro(falha) : volta("meta=conectado");
  }
  if (!perfil && acao !== "pixel-remover") return erro("Perfil não encontrado.");
  if (acao === "atualizar") {
    try { perfil.contas = await lerContas(env, perfil.token, buscar); } catch (e) { return erro(`Não consegui ler as contas: ${(e && e.message) || "erro"}`); }
    if (perfil.ligadas) { const ids = new Set(perfil.contas.map((c) => c.id)); perfil.ligadas = perfil.ligadas.filter((x) => ids.has(x)); }
    await gravarPerfis(env, perfis);
    return volta("meta=lista");
  }
  if (acao === "contas") {
    const conhecidas = new Set(perfil.contas.map((c) => c.id));
    const marcadas = [...new Set(f.getAll("conta").map(String).filter((x) => conhecidas.has(x)))];
    perfil.ligadas = f.get("todas") === "1" || (conhecidas.size > 0 && marcadas.length === conhecidas.size) ? null : marcadas; // [] = perfil desligado
    await gravarPerfis(env, perfis);
    return volta("meta=contas");
  }
  if (acao === "remover") {
    if (perfil.id === SERVIDOR) return erro("Esse token está no servidor (META_ADS_TOKEN). Para tirar, apague o segredo; ou desligue as contas dele.");
    await gravarPerfis(env, perfis.filter((p) => p !== perfil));
    return volta("meta=saiu");
  }
  if (acao === "pixel-remover") {
    if (env.VISITAS.delete) await env.VISITAS.delete(KV_PIXEL); else await env.VISITAS.put(KV_PIXEL, "{}");
    return volta("ok=1");
  }
  return new Response("ação inválida", { status: 400 });
}

// ---------- tela (aba Anúncios) ----------
const MSG = { conectado: "Perfil conectado. Escolha as contas abaixo; a primeira leitura acontece na próxima hora (ou clique em “Ler agora”).", contas: "Contas salvas.", lista: "Lista de contas atualizada.", saiu: "Perfil removido." };
const FB = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1877f2"/><path fill="#fff" d="M13.4 19.5v-6.3h2.1l.3-2.5h-2.4V9.2c0-.7.2-1.2 1.2-1.2h1.3V5.8a17 17 0 0 0-1.9-.1c-1.9 0-3.2 1.2-3.2 3.3v1.8H8.7v2.5h2.1v6.3z"/></svg>`;

const FB_BRANCO = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#fff" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v2.9h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z"/></svg>`;
export const CSS_CONEXAO = `
.mc-botoes{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.mc-botoes form{margin:0}
.mc-fb{display:inline-flex;align-items:center;gap:10px;background:#1877f2!important;color:#fff!important;border:0!important;border-radius:6px!important;padding:10px 18px!important;font-weight:600;font-size:14px;cursor:pointer}.mc-fb:hover{background:#166fe0!important}
.mc-link{background:none!important;border:0!important;padding:0!important;color:var(--mut,#b4b7bd)!important;text-decoration:underline;font-size:13px;cursor:pointer}
.mc-vence{color:#ff9f43}
.mc-bloco{background:var(--s1,#283046);border-radius:8px;margin:0 0 18px;max-width:620px;box-shadow:0 4px 24px #0000003d}
.mc-cab{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid var(--bd,#3b4253)}.mc-cab h2{margin:0;font-size:16px;font-weight:600;flex:1}
.mc-corpo{padding:16px 20px}.mc-rot{font-size:13px;color:var(--mut,#b4b7bd);margin:0 0 10px}
.mc-perfil{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid var(--bd2,#404656);border-radius:6px;padding:12px 14px;margin:0 0 10px;font-size:14px}
.mc-perfil small{display:block;color:var(--mut,#b4b7bd);font-size:12px;margin-top:2px}
details.mc-grupo{border:1px solid var(--bd2,#404656);border-radius:6px;margin:0 0 10px}details.mc-grupo>summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:12px 14px;font-size:14px}
details.mc-grupo>summary::-webkit-details-marker{display:none}details.mc-grupo>summary::after{content:"›";display:inline-block;font-size:18px;color:var(--mut,#b4b7bd);transition:transform .15s}details.mc-grupo[open]>summary::after{transform:rotate(90deg)}
.mc-n{color:var(--mut,#b4b7bd);margin-left:6px}.mc-lista{padding:4px 14px 10px;border-top:1px solid var(--bd,#3b4253)}
.mc-linha{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;font-size:13.5px}.mc-linha small{display:block;color:var(--mut,#b4b7bd);font-size:12px}
.mc-todas{justify-content:flex-end;gap:10px;color:var(--mut,#b4b7bd)}.mc-bm{margin:10px 0 2px;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut,#b4b7bd)}
.mc-sw{appearance:none;-webkit-appearance:none;flex:none;width:38px!important;min-width:38px;height:21px!important;min-height:0!important;max-height:21px;padding:0!important;border:0!important;border-radius:99px!important;background:#4b5263!important;position:relative;cursor:pointer;margin:0;box-shadow:none!important;transition:background .15s}
.mc-sw::after{content:"";position:absolute;top:3px;left:3px;width:15px;height:15px;border-radius:50%;background:#fff;transition:left .15s}.mc-sw:checked{background:var(--pri,#005ae3)!important}.mc-sw:checked::after{left:20px}
.mc-passos{margin:4px 0 14px 18px;padding:0;display:grid;gap:7px;font-size:13.5px;line-height:1.45}.mc-ok{font-size:12.5px;color:#28c76f;margin-left:8px}
.mc-vazio{color:var(--mut,#b4b7bd);font-size:13px;padding:6px 0}
.mc-dl{display:grid;gap:8px;margin:0 0 14px;font-size:13.5px}.mc-dl div{display:flex;justify-content:space-between;gap:12px}.mc-dl dt{color:var(--mut,#b4b7bd)}.mc-dl dd{margin:0;text-align:right}
.mc-ler{display:flex;gap:10px;margin:0 0 8px}.px-numeros{max-width:620px}.mc-ler .ig-input{max-width:200px}
`;

export function htmlConexaoMeta(perfis, { esc, base, msg = "", erroMsg = "", facebook = false, agora = Date.now() }) {
  const avisos = `${Object.hasOwn(MSG, msg) ? `<div class="alerta ok">${MSG[msg]}</div>` : ""}${erroMsg ? `<div class="alerta">${esc(erroMsg)}</div>` : ""}`;
  const acao = `${base}/meta-conexao`;
  const oculto = (k, v) => `<input type="hidden" name="${k}" value="${esc(v)}">`;
  const dia = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10).split("-").reverse().join("/");
  const sub = (p) => {
    if (p.id === SERVIDOR) return "token configurado no servidor";
    if (p.via !== "facebook") return `token •••${esc(p.token.slice(-4))}`;
    if (!p.expira) return "conectado pelo Facebook";
    const falta = p.expira - agora;
    return falta <= 0 ? `<span class="mc-vence">acesso venceu em ${dia(p.expira)}: entre com o Facebook de novo</span>`
      : falta < 7 * 86400000 ? `<span class="mc-vence">acesso vence em ${dia(p.expira)}: entre com o Facebook de novo</span>` : `conectado pelo Facebook · renovar até ${dia(p.expira)}`;
  };
  const linhaPerfil = (p) => `<div class="mc-perfil"><span><b>${esc(p.nome || "Perfil")}</b><small>${sub(p)}</small></span>
<details class="ig-menu"><summary aria-label="Ações do perfil">⋮</summary><div class="ig-menu-lista">
<form method="post" action="${acao}">${oculto("acao", "atualizar")}${oculto("perfil", p.id)}<button>Atualizar contas</button></form>
${p.id === SERVIDOR ? "" : `<form method="post" action="${acao}" onsubmit="return confirm('Remover este perfil? As contas dele param de ser lidas.')">${oculto("acao", "remover")}${oculto("perfil", p.id)}<button class="ig-perigo">Deletar</button></form>`}
</div></details></div>`;
  const grupo = (p) => {
    const lig = p.ligadas ? new Set(p.ligadas) : null;
    const porBm = new Map();
    for (const c of p.contas) { const k = c.bm || ""; if (!porBm.has(k)) porBm.set(k, []); porBm.get(k).push(c); }
    const varios = porBm.size > 1;
    const linhas = [...porBm.entries()].sort(([a], [b]) => (a ? a.localeCompare(b) : 1)).map(([bm, cs]) => `${varios ? `<p class="mc-bm">${bm ? esc(bm) : "Sem BM"}</p>` : ""}${cs.map((c) => `<label class="mc-linha"><span>${esc(c.nome)}<small>status: ${esc(c.status)}</small></span><input class="mc-sw" type="checkbox" name="conta" value="${esc(c.id)}"${!lig || lig.has(c.id) ? " checked" : ""} aria-label="Ligar ${esc(c.nome)}"></label>`).join("")}`).join("");
    const corpo = p.contas.length ? `<form method="post" action="${acao}" data-mc-auto>${oculto("acao", "contas")}${oculto("perfil", p.id)}
<label class="mc-linha mc-todas"><span>Ativar todas:</span><input class="mc-sw" type="checkbox" name="todas" value="1"${lig ? "" : " checked"} data-mc-todas></label>${linhas}
<noscript><button class="ig-btn">Salvar</button></noscript></form>`
      : `<p class="mc-vazio">Lista de contas ainda não carregada.</p><form method="post" action="${acao}">${oculto("acao", "atualizar")}${oculto("perfil", p.id)}<button class="ig-btn2">Carregar contas</button></form>`;
    return `<details class="mc-grupo"${perfis.length === 1 ? " open" : ""}><summary><span>${esc(p.nome || "Perfil")}<span class="mc-n">(${p.contas.length})</span></span></summary><div class="mc-lista">${corpo}</div></details>`;
  };
  const perfisHtml = perfis.length ? perfis.map(linhaPerfil).join("") : `<p class="mc-vazio">Nenhum perfil conectado ainda.</p>`;
  const gaveta = `<aside id="ig-meta-add" class="ig-lateral" hidden><div class="ig-lat-caixa" role="dialog" aria-modal="true" aria-label="Adicionar perfil">
<header class="ig-cab"><h2>Adicionar perfil da Meta</h2><button type="button" class="ig-fechar" data-ig-fechar aria-label="Fechar">×</button></header><div class="ig-corpo">
<ol class="mc-passos"><li>Abra o <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noopener">Business Manager → Usuários do sistema</a> e crie um usuário (Administrador).</li>
<li>Em <b>Atribuir ativos</b>, dê acesso às contas de anúncio que o Batfy vai ler.</li><li>Clique em <b>Gerar token</b>, marque <code>ads_read</code> e <code>ads_management</code>, validade <b>Nunca</b>, e cole aqui.</li></ol>
<form method="post" action="${acao}">${oculto("acao", "adicionar")}<label class="ig-campo"><span>Token de acesso</span><input class="ig-input" type="password" name="token" autocomplete="off" required placeholder="EAA…" data-ig-foco></label>
<p class="ig-sec">Tem outro Business Manager? Adicione um perfil para cada um. O token fica só no seu Batfy e nunca aparece de novo.</p>
<div class="ig-acoes"><button type="button" class="ig-btn2" data-ig-fechar>Cancelar</button><button class="ig-btn" type="submit">Conectar</button></div></form></div></div></aside>`;
  const js = `<script>(()=>{const salvar=async(f,mudou)=>{const b=f.closest(".mc-lista").previousElementSibling;try{const r=await fetch(f.action,{method:"POST",body:new FormData(f),headers:{accept:"application/json"}});const ok=r.ok;let s=b.querySelector(".mc-ok");if(!s){s=document.createElement("span");s.className="mc-ok";b.firstElementChild.appendChild(s)}s.textContent=ok?"salvo ✓":"não salvou";s.style.color=ok?"":"#ea5455";if(!ok)mudou.forEach(([x,v])=>x.checked=v)}catch{mudou.forEach(([x,v])=>x.checked=v);alert("Não consegui salvar. Tente de novo.")}};
document.addEventListener("change",e=>{const t=e.target,f=t.form;if(!f||!f.matches("[data-mc-auto]"))return;const todos=[...f.querySelectorAll("input[type=checkbox]")],antes=todos.map(x=>[x,x===t?!t.checked:x.checked]);if(t.matches("[data-mc-todas]"))f.querySelectorAll("input[name=conta]").forEach(x=>x.checked=t.checked);else{const a=f.querySelector("[data-mc-todas]");if(a)a.checked=[...f.querySelectorAll("input[name=conta]")].every(x=>x.checked)}salvar(f,antes)})})()</script>`;
  return `<style>${CSS_CONEXAO}</style>${avisos}
<section class="mc-bloco"><header class="mc-cab">${FB}<h2>Meta Ads</h2></header><div class="mc-corpo"><p class="mc-rot">Conecte seus perfis por aqui:</p>${perfisHtml}
${facebook ? `<div class="mc-botoes"><form method="post" action="${base}/meta-facebook"><button class="mc-fb" type="submit">${FB_BRANCO}Entrar com Facebook</button></form>
<button type="button" class="mc-link" data-ig-abrir="ig-meta-add">Usar token do Business Manager</button></div>` : `<button type="button" class="ig-btn" data-ig-abrir="ig-meta-add">Adicionar perfil</button>`}</div></section>
<section class="mc-bloco"><header class="mc-cab"><h2>Contas de Anúncio (Meta)</h2></header><div class="mc-corpo"><p class="mc-rot">Escolha suas contas de anúncio:</p>${perfis.length ? perfis.map(grupo).join("") : `<p class="mc-vazio">Adicione um perfil para ver as contas.</p>`}</div></section>${gaveta}${js}`;
}
