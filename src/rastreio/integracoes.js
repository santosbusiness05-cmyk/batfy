// Tela Integrações no desenho da UTMify: Anúncios · Webhooks · UTMs · Pixel · WhatsApp · Testes.
// Mostra só o que existe de verdade: status vem dos pedidos gravados, dos webhooks e do gasto guardado, nunca de promessa.
// Webhooks (14/12): URL pública /wh/<id> por plataforma (webhooks.js). Credenciais de API = as "entradas" (formato UTMify).
import { banco } from "./objeto.js";
import { PLATAFORMAS } from "./webhooks.js";
import { gastoPorDia, somarGasto } from "./gasto.js";
import { diaBR } from "../funil.js";
import { lerConfig, PADRAO, textoDasRegras } from "./pixel.js";
import { lerUltimoTeste, htmlTestes } from "./testes-integracao.js";
import { htmlConexaoMeta, CSS_CONEXAO } from "./conexao-meta.js";

const DIA = 86400000;
const FUSO_MS = 3 * 3600 * 1000;
export const ABAS = { anuncios: "Anúncios", webhooks: "Webhooks", utms: "UTMs", pixel: "Pixel", whatsapp: "WhatsApp", testes: "Testes" };
export const ABA_PADRAO = "webhooks";
// Credenciais de API: mesma lista que o painel.js aceita ao criar.
const PROVEDORES = { cakto: "Cakto", tmb: "TMB", kiwify: "Kiwify", hotmart: "Hotmart", perfectpay: "PerfectPay", outro: "Outro" };
// Aparecem na grade, mas sem formato confirmado em fonte oficial: não clicáveis.
const SEM_FORMATO = ["Kirvano", "Eduzz", "Braip", "Monetizze", "Lastlink", "Ticto", "Greenn", "Hubla", "Cartpanda", "Yampi"];

const reais = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const quando = (ms) => (ms ? new Date(ms - FUSO_MS).toISOString().slice(5, 16).replace("T", " às ").replace(/^(\d\d)-(\d\d)/, "$2/$1") : "—");
const ha = (ms, agora) => {
  if (!ms) return "nunca";
  const min = Math.round((agora - ms) / 60000);
  return min < 2 ? "agora" : min < 60 ? `há ${min} min` : min < 48 * 60 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} dias`;
};

// Cada parte é lida sozinha: se uma falhar, a tela mostra o erro só nela.
async function tentar(fn) { try { return { ok: await fn() }; } catch (e) { return { erro: String((e && e.message) || e).slice(0, 160) }; } }

export async function dadosIntegracoes(env, agora = Date.now()) {
  const dias30 = Array.from({ length: 30 }, (_, i) => diaBR(agora - i * DIA));
  const [entradas, webhooks, uso, gasto] = await Promise.all([
    tentar(() => banco(env, "entradas")),
    tentar(() => banco(env, "webhooks")),
    tentar(() => banco(env, "uso")),
    tentar(async () => {
      const dias = await gastoPorDia(env, dias30);
      const soma = somarGasto(dias);
      const contas = new Set(), ultimaApi = [];
      for (const d of dias) {
        if (d.fonte === "api") ultimaApi.push(d.recebido || 0);
        for (const c of d.campanhas || []) if (c.conta) contas.add(c.conta);
      }
      const hoje = dias.find((d) => d.dia === dias30[0]);
      return { soma, contas: [...contas].sort(), recebidoApi: Math.max(0, ...ultimaApi) || null, hoje, campanhasHoje: (hoje && hoje.campanhas || []).filter((c) => c.gasto > 0).length };
    }),
  ]);
  const [leitura, pixelCfg, ultimoTeste] = await Promise.all([env.VISITAS.get("meta:leitura", "json").catch(() => null), lerConfig(env), lerUltimoTeste(env)]);
  return { entradas, webhooks, uso, gasto, leitura, pixelCfg, ultimoTeste, agora };
}

const selo = (tipo, texto) => `<span class="selo ${tipo}">${texto}</span>`;
const copiar = (valor, esc) => `<span class="copia"><code>${esc(valor)}</code><button type="button" class="b2" data-copiar="${esc(valor)}">Copiar</button></span>`;
const falhou = (parte, esc) => `<div class="alerta neg">Não consegui ler estes dados agora (${esc(parte.erro || "erro")}). O resto da tela segue normal; tente “Atualizar” em 1 minuto.</div>`;

function cartao({ sigla, cor, nome, selo: s, texto, linhas = [], acoes = "" }) {
  return `<article class="icard"><header><i class="sig" style="--c:${cor}">${sigla}</i><div><b>${nome}</b>${s}</div></header>
<p>${texto}</p>${linhas.length ? `<dl>${linhas.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}${acoes ? `<footer>${acoes}</footer>` : ""}</article>`;
}

// ---------- aba Webhooks (dois cartões lado a lado, como na UTMify) ----------
const urlWebhook = (host, id) => `https://${host}/wh/${id}`;
const statusTxt = (ativo) => `Status: ${ativo ? `<i class="ig-on">Ativado</i>` : `<i class="ig-off">Desativado</i>`}`;
// Chave por checkout "mandar a Compra à Meta" (como o Pixel da UTMify). Aviso no ligar: se o checkout já tem o pixel, conta 2x.
const AVISO_PIXEL = "Ligar o envio da Compra à Meta? Só ligue se este checkout NÃO tem o pixel da Meta instalado; se tiver, a venda conta duas vezes.";
const linhaCompra = (ligado, ativo = 1) => `<span class="ig-sec">Compra à Meta: ${!ligado ? `<i class="ig-off">desligado</i>` : ativo ? `<i class="ig-on">enviando com as UTMs</i>` : `<i class="ig-off">ligado, mas parado (integração desativada)</i>`}</span>`;
const formCompra = (ligado, acao, id, esc) => `<form method="post" action="${acao}"${ligado ? "" : ` onsubmit="return confirm('${AVISO_PIXEL}')"`}><input type="hidden" name="acao" value="${ligado ? "compra-desligar" : "compra-ligar"}"><input type="hidden" name="id" value="${esc(id)}"><button>${ligado ? "Parar de mandar a Compra à Meta" : "Mandar a Compra à Meta"}</button></form>`;
const botaoCopiar = (valor, esc, rotulo = "Copiar URL") => `<button type="button" data-copiar="${esc(valor)}">${rotulo}</button>`;

function itemWebhook(w, { base, host, esc, agora }) {
  const plat = (PLATAFORMAS[w.plataforma] || { nome: w.plataforma }).nome;
  const form = (acao, rotulo, extra = "", attrs = "") => `<form method="post" action="${base}/webhooks"${attrs}><input type="hidden" name="acao" value="${acao}"><input type="hidden" name="id" value="${esc(w.id)}">${extra}<button${acao === "apagar" ? ' class="ig-perigo"' : ""}>${rotulo}</button></form>`;
  const uso = w.recebidos ? `${num(w.recebidos)} recebido(s) · último ${ha(w.ultimo_em, agora)}` : "Nada recebido ainda";
  return `<article class="ig-item${w.ativo ? "" : " ig-desligado"}"><div class="ig-item-txt"><b class="ig-plat">${esc(plat)}</b><span class="ig-nome">${esc(w.nome)}</span><span>${statusTxt(w.ativo)}</span>${linhaCompra(w.enviar_compra, w.ativo)}<small class="ig-sec">${uso}${w.com_token ? " · token conferido" : ""}</small></div>
<details class="ig-menu"><summary aria-label="Ações do webhook">⋮</summary><div class="ig-menu-lista">
${w.ativo ? form("desativar", "Desativar") : form("ativar", "Ativar")}
${formCompra(w.enviar_compra, `${base}/webhooks`, w.id, esc)}
${form("renomear", "Editar nome", `<input name="nome" value="${esc(w.nome)}" maxlength="60" required aria-label="Novo nome">`, ' class="ig-renomear"')}
${botaoCopiar(urlWebhook(host, w.id), esc)}
${form("apagar", "Apagar", "", ` onsubmit="return confirm('Quer mesmo apagar este webhook? Essa ação não poderá ser desfeita: a plataforma passa a receber erro nesta URL.')"`)}
</div></details></article>`;
}

function itemCredencial(e, { base, host, esc }) {
  return `<article class="ig-item${e.ativo ? "" : " ig-desligado"}"><div class="ig-item-txt"><b class="ig-plat">${esc(PROVEDORES[e.provedor] || e.provedor)}</b><span class="ig-nome">${esc(e.nome)}</span><span>${statusTxt(e.ativo)}</span>${linhaCompra(e.enviar_compra, e.ativo)}</div>
<details class="ig-menu"><summary aria-label="Ações da credencial">⋮</summary><div class="ig-menu-lista">
${formCompra(e.enviar_compra, `${base}/entradas?aba=webhooks`, e.id, esc)}
${e.ativo ? `<form method="post" action="${base}/entradas?aba=webhooks" onsubmit="return confirm('Desativar esta credencial? O token para de funcionar e não dá para religar.')"><input type="hidden" name="acao" value="desativar"><input type="hidden" name="id" value="${esc(e.id)}"><button class="ig-perigo">Desativar</button></form>` : ""}
${botaoCopiar(`https://${host}/api-credentials/orders`, esc, "Copiar URL da API")}</div></details></article>`;
}

function abaWebhooks(d, ctx) {
  const { base, host, esc, novo, criado } = ctx;
  const lista = d.webhooks.erro ? falhou(d.webhooks, esc) : (d.webhooks.ok || []).map((w) => itemWebhook(w, ctx)).join("");
  const avisoCriado = criado ? `<div class="ig-aviso"><b>Webhook criado.</b> Cole esta URL na ${esc((PLATAFORMAS[criado.plataforma] || {}).nome || "plataforma")}:<span class="copia"><code>${esc(urlWebhook(host, criado.id))}</code><button type="button" class="b2" data-copiar="${esc(urlWebhook(host, criado.id))}">Copiar</button></span></div>` : "";
  const avisoToken = novo ? `<div class="ig-aviso"><b>Credencial criada: copie o token agora, ele não aparece de novo.</b><span class="copia"><code>${esc(novo)}</code><button type="button" class="b2" data-copiar="${esc(novo)}">Copiar</button></span>
<small class="ig-sec">No checkout, no lugar da UTMify: URL <code>https://${esc(host)}/api-credentials/orders</code> e cabeçalho <code>x-api-token</code> com o token acima. O JSON é o mesmo da UTMify.</small></div>` : "";
  const creds = d.entradas.erro ? falhou(d.entradas, esc) : (d.entradas.ok || []).map((e) => itemCredencial(e, ctx)).join("");
  const plats = [...Object.entries(PLATAFORMAS).map(([k, p]) => `<button type="button" class="ig-plat-btn" data-plat="${k}" data-nome="${esc(p.nome)}" data-token="${esc(p.token)}" data-dica="${esc(p.dica)}">${esc(p.nome)}</button>`),
    ...SEM_FORMATO.map((n) => `<button type="button" class="ig-plat-btn" disabled title="Formato do webhook ainda não confirmado em fonte oficial">${n}<small>ainda não</small></button>`)].join("");
  const opcoes = Object.entries(PROVEDORES).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
  return `<div class="ig-grade">
<section class="ig-cartao"><header class="ig-cab"><h2>Webhooks</h2></header><div class="ig-corpo">
<p class="ig-sec">Adicione webhooks para se conectar com as plataformas de venda:</p>${avisoCriado}
<div class="ig-lista">${lista || `<p class="ig-sec">Nenhum webhook ainda.</p>`}</div>
<button type="button" class="ig-btn" data-ig-abrir="ig-novo-wh">Adicionar Webhook</button>
<p class="ig-sec ig-nota">Vendas destes webhooks entram no painel (Resumo, Pedidos, UTMs). A Compra só vai à Meta (com as UTMs) no checkout em que você ligar “Mandar a Compra à Meta” no menu ⋮. Não liberam acesso a produto.</p></div></section>
<section class="ig-cartao"><header class="ig-cab"><h2>Credenciais de API</h2></header><div class="ig-corpo">
<p class="ig-sec">Para checkouts que mandam vendas por API no formato da UTMify (ex.: TMB pelo Pipedream):</p>${avisoToken}
<div class="ig-lista">${creds || `<p class="ig-sec">Nenhuma credencial ainda.</p>`}</div>
<button type="button" class="ig-btn" data-ig-abrir="ig-nova-cred">Adicionar Credencial</button></div></section></div>

<aside id="ig-novo-wh" class="ig-lateral" hidden><div class="ig-lat-caixa" role="dialog" aria-modal="true" aria-label="Adicionar Webhook">
<header class="ig-cab"><h2>Adicionar Webhook</h2><button type="button" class="ig-fechar" data-ig-fechar aria-label="Fechar">×</button></header><div class="ig-corpo">
<div data-passo="1"><p class="ig-sec">Selecione uma plataforma para começar:</p><input type="search" class="ig-input" placeholder="Buscar plataforma" aria-label="Buscar plataforma" data-ig-busca>
<div class="ig-plats">${plats}</div><p class="ig-sec">Outra plataforma? Se ela manda vendas no formato da UTMify, use “Adicionar Credencial”.</p></div>
<form data-passo="2" hidden method="post" action="${base}/webhooks" data-ig-criar><input type="hidden" name="acao" value="criar"><input type="hidden" name="plataforma" value="">
<p class="ig-escolhida">Plataforma: <b data-ig-plat-nome></b></p>
<label class="ig-campo"><span>Nome</span><input class="ig-input" name="nome" required maxlength="60" placeholder="Ex.: Kiwify principal"></label>
<label class="ig-campo"><span data-ig-token-rot>Chave da plataforma</span><input class="ig-input" name="token" maxlength="200" autocomplete="off" required></label><small class="ig-sec" data-ig-dica></small>
<p class="ig-erro" data-ig-erro hidden></p>
<div class="ig-acoes"><button type="button" class="ig-btn2" data-ig-voltar>Voltar</button><button class="ig-btn">Salvar Webhook</button></div></form>
<div data-passo="3" hidden><p><b>URL do webhook gerada.</b> Cole na plataforma:</p><span class="copia"><code data-ig-url></code><button type="button" class="b2" data-copiar="" data-ig-copiar-url>Copiar</button></span>
<p class="ig-sec">Na plataforma, marque os eventos de compra (aprovada, recusada, reembolso, chargeback e boleto/Pix gerado). Cada envio aparece na tela Eventos.</p>
<a class="ig-btn" href="${base}/entradas?aba=webhooks">Concluir</a></div>
</div></div></aside>

<aside id="ig-nova-cred" class="ig-lateral" hidden><div class="ig-lat-caixa" role="dialog" aria-modal="true" aria-label="Adicionar Credencial">
<header class="ig-cab"><h2>Adicionar Credencial</h2><button type="button" class="ig-fechar" data-ig-fechar aria-label="Fechar">×</button></header><div class="ig-corpo">
<form method="post" action="${base}/entradas?aba=webhooks"><input type="hidden" name="acao" value="criar">
<label class="ig-campo"><span>Nome</span><input class="ig-input" name="nome" required maxlength="60" placeholder="Ex.: TMB principal"></label>
<label class="ig-campo"><span>Plataforma</span><select class="ig-input" name="provedor">${opcoes}</select></label>
<div class="ig-acoes"><button class="ig-btn">Criar Credencial</button></div></form>
<p class="ig-sec">O token aparece uma vez só, logo depois de criar.</p></div></div></aside>`;
}

// Painel lateral: abrir/fechar, busca, escolher plataforma e salvar sem sair da página.
export const SCRIPT_IG = `<script>(()=>{const passo=(p,n)=>p.querySelectorAll("[data-passo]").forEach(x=>x.hidden=x.dataset.passo!==n);
const fechar=()=>document.querySelectorAll(".ig-lateral").forEach(x=>x.hidden=true);
document.addEventListener("keydown",e=>{const k=e.target;if(k&&k.matches&&k.matches("[data-ig-abrir][role=button]")&&(e.key==="Enter"||e.key===" ")){e.preventDefault();k.click();return}if(e.key==="Escape"){fechar();document.querySelectorAll("details.ig-menu[open]").forEach(m=>m.open=false)}});
document.addEventListener("click",e=>{const t=e.target;document.querySelectorAll("details.ig-menu[open]").forEach(m=>{if(!m.contains(t))m.open=false});
const ab=t.closest("[data-ig-abrir]"),mn=t.closest("details.ig-menu");if(ab&&(!mn||mn.contains(ab))){const p=document.getElementById(ab.dataset.igAbrir);p.hidden=false;passo(p,"1");const i=p.querySelector("[data-ig-foco]")||p.querySelector("input:not([type=hidden])");if(i)i.focus();return}
if(t.closest("[data-ig-fechar]")||t.classList.contains("ig-lateral")){fechar();return}
const mais=t.closest("[data-px-mais]");if(mais){const g=mais.closest(".ig-lateral")||document,l=g.querySelector('[data-px-lista="'+mais.dataset.pxMais+'"]');if(l&&l.children.length<20){l.insertAdjacentHTML("beforeend",g.querySelector('[data-px-modelo="'+mais.dataset.pxMais+'"]').innerHTML);const c=l.lastElementChild.querySelector("input");if(c)c.focus()}return}
const tira=t.closest("[data-px-tira]");if(tira){tira.closest(".px-linha").remove();return}
if(t.closest("[data-ig-voltar]")){passo(t.closest(".ig-lateral"),"1");return}
const pl=t.closest("[data-plat]");if(pl&&!pl.disabled){const p=pl.closest(".ig-lateral");
const f=p.querySelector("[data-ig-criar]");f.plataforma.value=pl.dataset.plat;p.querySelector("[data-ig-plat-nome]").textContent=pl.dataset.nome;
p.querySelector("[data-ig-token-rot]").textContent=pl.dataset.token;p.querySelector("[data-ig-dica]").textContent=pl.dataset.dica;if(!f.nome.value)f.nome.value=pl.dataset.nome;passo(p,"2");f.nome.focus()}});
document.querySelectorAll("[data-ig-busca]").forEach(b=>b.addEventListener("input",()=>{const q=b.value.trim().toLowerCase();b.closest("[data-passo]").querySelectorAll(".ig-plat-btn").forEach(x=>x.hidden=!!q&&!x.textContent.toLowerCase().includes(q))}));
document.querySelectorAll("[data-ig-criar]").forEach(f=>f.addEventListener("submit",async e=>{e.preventDefault();const p=f.closest(".ig-lateral"),er=f.querySelector("[data-ig-erro]");er.hidden=true;
try{const r=await fetch(f.action,{method:"POST",body:new FormData(f),headers:{accept:"application/json"}});const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.erro||"não salvou");
p.querySelector("[data-ig-url]").textContent=j.url;p.querySelector("[data-ig-copiar-url]").dataset.copiar=j.url;passo(p,"3")}catch(x){er.textContent="Não consegui salvar: "+x.message;er.hidden=false}}));})()</script>`;

export const CSS_IG = `
.ig-abas a.on{color:var(--pri,#005ae3);border-bottom:2px solid var(--pri,#005ae3)}
.ig-grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:24px;align-items:start;margin-bottom:24px}
.ig-cartao{background:var(--s1,#283046);border-radius:6px;color:var(--tx,#d0d2d6);box-shadow:0 4px 24px 0 #0000003d;min-width:0}
.ig-cab{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:15px 21px;border-bottom:1px solid var(--bd,#3b4253)}
.ig-cab h2{margin:0;font-size:16px;font-weight:600;color:var(--tx,#d0d2d6)}
.ig-corpo{padding:18px 21px}.ig-sec{color:var(--mut,#b4b7bd);font-size:13.5px;margin:0 0 14px;line-height:1.45}.ig-nota{margin:16px 0 0;font-size:12.5px}
.ig-lista{display:grid;gap:12px;margin-bottom:18px}
.ig-item{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;border:1px solid var(--bd2,#404656);border-radius:6px;padding:12px 14px}
.ig-item.ig-desligado{opacity:.7}.ig-item-txt{display:grid;gap:3px;min-width:0}.ig-item-txt .ig-sec{margin:2px 0 0;font-size:12px}
.ig-plat{font-size:15px;font-weight:700;color:var(--tx,#d0d2d6)}.ig-nome{color:var(--mut,#b4b7bd);overflow-wrap:anywhere}
.ig-on{color:#28c76f;font-style:normal;font-weight:600}.ig-off{color:#ea5455;font-style:normal;font-weight:600}
.ig-btn{display:inline-flex;align-items:center;justify-content:center;height:38px;padding:11px 21px;border-radius:5px;border:1px solid var(--pri,#005ae3);background:var(--pri,#005ae3)!important;color:#fff!important;font:inherit;font-size:14px;font-weight:500;line-height:1;cursor:pointer;text-decoration:none;box-sizing:border-box}
.ig-btn:hover{filter:brightness(1.1)}
.ig-btn2{height:38px;padding:11px 21px;border-radius:5px;border:1px solid var(--bd2,#404656)!important;background:transparent!important;color:var(--tx,#d0d2d6)!important;font:inherit;font-size:14px;line-height:1;cursor:pointer}
.ig-input{width:100%;box-sizing:border-box;height:38px;padding:8px 14px;background:var(--s1,#283046)!important;border:1px solid var(--bd2,#404656)!important;border-radius:5px!important;color:var(--tx,#d0d2d6)!important;font:inherit}
.ig-input:focus{outline:none;border-color:var(--pri,#005ae3)!important}
.ig-campo{display:grid;gap:6px;margin:0 0 14px;font-size:13px;color:var(--mut,#b4b7bd)}
.ig-acoes{display:flex;gap:10px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap}.ig-escolhida{margin:0 0 14px}
.ig-aviso{display:grid;gap:8px;border:1px solid var(--pri,#005ae3);border-radius:6px;padding:12px 14px;margin:0 0 14px;background:#005ae314}
.ig-erro{color:#ea5455;margin:6px 0 0;font-size:13px}
.px-card{cursor:pointer}.px-card:hover{border-color:var(--pri,#005ae3)}.px-card:focus-visible{outline:2px solid var(--pri,#005ae3);outline-offset:2px}
.px-regra{border:1px solid var(--bd,#3b4253);border-radius:10px;padding:12px 14px 4px;margin:0 0 14px;background:var(--s2,#161d31)}
.px-regra legend{padding:0 6px;font-weight:600;font-size:13.5px;color:var(--tx,#d0d2d6)}.px-sub{margin:4px 0 8px;font-size:12.5px;color:var(--mut,#b4b7bd);text-transform:uppercase;letter-spacing:.03em}
.px-linha{display:grid;grid-template-columns:150px 1fr 34px;gap:8px;margin:0 0 8px}.px-tira{background:none;border:1px solid var(--bd,#3b4253);border-radius:6px;color:var(--mut,#b4b7bd);cursor:pointer;font-size:16px}
.px-tira:hover{color:#ea5455;border-color:#ea5455}.px-mais{margin:0 0 12px}
details.ig-menu{position:relative;margin:0;flex:none}details.ig-menu>summary{list-style:none;cursor:pointer;padding:2px 10px;border-radius:5px;color:var(--mut,#b4b7bd);font-size:18px;line-height:1.4}
details.ig-menu>summary::-webkit-details-marker{display:none}details.ig-menu>summary:hover,details.ig-menu[open]>summary{background:var(--s2,#161d31)}
.ig-menu-lista{position:absolute;right:0;top:32px;z-index:20;min-width:230px;display:grid;gap:2px;padding:6px;background:var(--s1,#283046);border:1px solid var(--bd,#3b4253);border-radius:6px;box-shadow:0 8px 24px #00000066}
.ig-menu-lista form{margin:0}.ig-menu-lista button{display:block;width:100%;text-align:left;padding:8px 10px;border:0!important;border-radius:5px;background:transparent!important;color:var(--tx,#d0d2d6)!important;font:inherit;font-size:13.5px;cursor:pointer}
.ig-menu-lista button:hover{background:var(--s2,#161d31)!important}.ig-menu-lista .ig-perigo{color:#ea5455!important}
.ig-renomear{display:flex;gap:6px;align-items:center;padding:4px}.ig-renomear input{flex:1;min-width:0;height:32px;padding:4px 8px;background:var(--bg,#161d31)!important;border:1px solid var(--bd2,#404656)!important;border-radius:5px;color:var(--tx,#d0d2d6)!important;font:inherit;font-size:13px}.ig-renomear button{width:auto!important;white-space:nowrap}
.ig-lateral{position:fixed;inset:0;z-index:60;background:#0000008a;display:flex;justify-content:flex-end}.ig-lateral[hidden]{display:none}
.ig-lat-caixa{width:min(540px,100%);height:100%;overflow:auto;background:var(--s1,#283046);color:var(--tx,#d0d2d6);box-shadow:-8px 0 24px #00000066}
.ig-fechar{background:transparent!important;border:0!important;color:var(--mut,#b4b7bd)!important;font-size:24px;line-height:1;cursor:pointer;padding:0 4px}
.ig-plats{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin:14px 0}
.ig-plat-btn{display:grid;gap:3px;place-items:center;min-height:62px;padding:12px 8px;border:1px solid var(--bd2,#404656)!important;border-radius:6px;background:var(--bg,#161d31)!important;color:var(--tx,#d0d2d6)!important;font:inherit;font-weight:600;cursor:pointer}
.ig-plat-btn:hover:not(:disabled){border-color:var(--pri,#005ae3)!important}.ig-plat-btn:disabled{opacity:.45;cursor:not-allowed}.ig-plat-btn[hidden]{display:none}
.ig-plat-btn small{font-size:11px;font-weight:400;color:var(--mut,#b4b7bd)}
.ig-codigo{display:grid;gap:8px;margin:0 0 18px}.ig-codigo h3{margin:0;font-size:14px;font-weight:600}
.ig-codigo pre{margin:0;white-space:pre-wrap;word-break:break-all;background:var(--bg,#161d31);border:1px solid var(--bd2,#404656);border-radius:5px;padding:10px 12px;font-size:12.5px;color:var(--tx,#d0d2d6)}
.ig-codigo .ig-btn2{justify-self:start;height:32px;padding:6px 14px}
@media(max-width:700px){.ig-grade{grid-template-columns:1fr;gap:16px}.ig-cab,.ig-corpo{padding-left:14px;padding-right:14px}.ig-plats{grid-template-columns:repeat(2,1fr)}}
`;

// ---------- abas sem função ainda: texto curto e honesto ----------
const WA = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#25d366"/><path fill="#fff" d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.4 7.4 0 0 1-3.7-3.2c-.3-.5.3-.5.8-1.6.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 1.9.8 2.6.9 3.6.7.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.5c-1.7 0-3.3-.4-4.8-1.3L3.5 21l1-3.6A9.5 9.5 0 1 1 12 21.5z"/></svg>`;
const WA_MSG = { conectado: "Número conectado. As conversas que vierem dos anúncios começam a aparecer aqui.", saiu: "Número desconectado." };
function abaWhatsapp(d, { esc, base }) {
  const w = d.whatsapp || { conexao: null, numeros: {}, configurado: false };
  const n = w.numeros || {};
  const avisos = `${Object.hasOwn(WA_MSG, w.msg) ? `<div class="alerta ok">${WA_MSG[w.msg]}</div>` : ""}${w.erroMsg ? `<div class="alerta">${esc(w.erroMsg)}</div>` : ""}`;
  let corpo;
  if (w.conexao) {
    const c = w.conexao;
    corpo = `<div class="mc-perfil"><span><b>${esc(c.telefone || "Número conectado")}</b><small>${esc(c.nome || "WhatsApp oficial")}${c.caiu ? ` · <span class="mc-vence">a Meta desconectou o número: conecte de novo</span>` : " · conectado"}</small></span>
<details class="ig-menu"><summary aria-label="Ações do número">⋮</summary><div class="ig-menu-lista">
<form method="post" action="${base}/whatsapp" onsubmit="return confirm('Desconectar este número? As vendas pelo WhatsApp param de ir à Meta.')"><input type="hidden" name="acao" value="desconectar"><button class="ig-perigo">Desconectar</button></form>
</div></details></div>
<dl class="mc-dl"><div><dt>Conversas recebidas</dt><dd>${num(n.conversas || 0)}</dd></div><div><dt>Vieram de anúncio</dt><dd>${num(n.deAnuncio || 0)}</dd></div>
<div><dt>Vendas mandadas à Meta pelo WhatsApp</dt><dd>${num(n.vendas || 0)}</dd></div>${n.falhas ? `<div><dt>Falhas</dt><dd>${num(n.falhas)}${n.ultimoErro ? ` · ${esc(n.ultimoErro)}` : ""}</dd></div>` : ""}</dl>
<p class="ig-sec">Quando alguém chama pelo anúncio “Clique para o WhatsApp” e depois compra com o mesmo telefone, a Compra vai à Meta pelo WhatsApp e conta no ROAS do anúncio. Para isso, ligue “mandar a Compra à Meta” no webhook do checkout.</p>`;
  } else if (!w.configurado) {
    corpo = `<p class="mc-vazio">Para ligar o WhatsApp, grave a chave do Zernio no Batfy (<code>npx wrangler secret put ZERNIO_API_KEY</code>) e publique de novo. Passo a passo no LEIA-ME, parte 6.</p>`;
  } else {
    corpo = `<p class="mc-rot">Conecte o número que recebe as conversas dos anúncios:</p>
<form method="post" action="${base}/whatsapp"><input type="hidden" name="acao" value="conectar">
<label class="wa-op"><input type="radio" name="coexistencia" value="1" checked><span><b>Continuo usando o app WhatsApp Business no celular</b><small>Recomendado. A Meta pede para ler um QR code no celular e nada muda no seu atendimento.</small></span></label>
<label class="wa-op"><input type="radio" name="coexistencia" value="0"><span><b>Número novo, só na API</b><small>Para número que não está em nenhum app de WhatsApp.</small></span></label>
<button class="wa-btn" type="submit">${WA.replace('width="28" height="28"', 'width="18" height="18"')}Conectar WhatsApp</button></form>
<p class="ig-sec">Abre a janela oficial da Meta. Você entra com o Facebook, escolhe a empresa e o número, e volta para cá já conectado.</p>`;
  }
  return `<style>${CSS_CONEXAO}
.wa-op{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--bd2,#404656);border-radius:6px;padding:12px 14px;margin:0 0 10px;cursor:pointer;font-size:14px}.wa-op small{display:block;color:var(--mut,#b4b7bd);font-size:12.5px;margin-top:3px}.wa-op>span{flex:1;min-width:0}.wa-op input{flex:none;-webkit-appearance:radio;appearance:auto;width:16px!important;min-width:16px;height:16px!important;min-height:0!important;padding:0!important;margin:3px 0 0!important;border:0!important;box-shadow:none!important;accent-color:#25d366}
.wa-btn{display:inline-flex;align-items:center;gap:10px;background:#25d366!important;color:#0b2e17!important;border:0!important;border-radius:6px!important;padding:10px 18px!important;font-weight:700;font-size:14px;cursor:pointer;margin-top:4px}.wa-btn:hover{background:#1fbe5b!important}</style>${avisos}
<section class="mc-bloco"><header class="mc-cab">${WA}<h2>WhatsApp</h2></header><div class="mc-corpo">${corpo}</div></section>`;
}
function abaTestes(d, { base, esc, env = {} }) {
  const ws = d.webhooks.ok || [];
  const linhas = ws.map((w) => `<tr><td>${esc((PLATAFORMAS[w.plataforma] || { nome: w.plataforma }).nome)}</td><td>${esc(w.nome)}</td><td>${num(w.recebidos)}</td><td>${ha(w.ultimo_em, d.agora)}</td></tr>`).join("");
  return `${htmlTestes(d.ultimoTeste, { base, esc, env })}<section class="ig-cartao"><header class="ig-cab"><h2>Webhooks recebidos</h2></header><div class="ig-corpo">
<p class="ig-sec">Para testar o webhook, use o botão de teste da própria plataforma (ex.: “Testar Webhook” da Kiwify) e veja o envio chegar na tela <a href="${base}/eventos">Eventos</a>.</p>
${ws.length ? `<div class="tw"><table><thead><tr><th>Plataforma</th><th>Webhook</th><th>Recebidos</th><th>Último</th></tr></thead><tbody>${linhas}</tbody></table></div>` : ""}</div></section>`;
}
// ---------- aba Anúncios ----------
function abaAnuncios(d, { esc, agora, env = {}, base }) {
  let meta;
  if (d.gasto.erro) meta = falhou(d.gasto, esc);
  else {
    const g = d.gasto.ok, l = d.leitura;
    const atrasado = !g.recebidoApi || agora - g.recebidoApi > 26 * 3600000;
    const estado = l && !l.ok ? selo("neg", "Erro na leitura") : l && l.parcial ? selo("aviso", "Leitura parcial (veja os avisos)") : g.recebidoApi ? (atrasado ? selo("aviso", "Leitura atrasada") : selo("ok", "Conectado"))
      : !env.META_ADS_TOKEN ? selo("aviso", "Meta não conectada") : selo("aviso", "Ainda não leu");
    const tentativa = l ? `${quando(l.quando)} (${ha(l.quando, agora)}) · ${!l.ok ? `erro: ${esc(l.erro)}` : l.parcial ? `parcial: ${num(l.contas)} conta(s), as que falharam mantêm o gasto anterior` : `ok, ${num(l.contas)} conta(s)`}` : "nenhuma ainda";
    const avisos = l && l.ok && l.avisos && l.avisos.length ? [["Avisos", l.avisos.map(esc).join("<br>")]] : [];
    const linhas = [["Contas lidas", g.contas.length ? g.contas.map(esc).join(", ") : "—"], ["Última leitura com dados", g.recebidoApi ? `${quando(g.recebidoApi)} (${ha(g.recebidoApi, agora)})` : "nenhuma"], ["Última tentativa", tentativa], ...avisos,
      ["Gasto nos últimos 30 dias", `${reais(g.soma.gasto)} em ${num(g.soma.dias)} dia(s)`], ["Campanhas com gasto hoje", num(g.campanhasHoje)]];
    const ler = env.META_ADS_TOKEN && base ? `<form method="post" action="${base}/meta-ler" class="mc-ler"><input class="ig-input" type="date" name="desde" aria-label="Desde (opcional)" title="Desde (opcional, para trazer o histórico)"><button class="ig-btn" type="submit">Ler agora</button></form>
<p class="ig-sec">Lê sozinho de hora em hora. “Ler agora” sem data lê os últimos 3 dias; com data, traz o histórico desde ela.</p>` : "";
    meta = `<section class="mc-bloco"><header class="mc-cab"><h2>Leitura do gasto</h2>${estado}</header><div class="mc-corpo">
<dl class="mc-dl">${linhas.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>${ler}</div></section>`;
  }
  const conexao = htmlConexaoMeta(d.perfisMeta || [], { esc, base, facebook: Boolean((env.META_APP_ID && env.META_APP_SECRET) || env.CONECTOR_URL), agora, ...(d.metaMsg || {}) });
  return `${conexao}${meta}`;
}

// ---------- aba Pixel e CAPI ----------
const CAPI = { enviado: ["Enviado pelo rastreio", "ok"], fluxo_atual: ["Enviado pelo fluxo da Cakto", "ok"], falhou: ["Falhou", "neg"], sem_token: ["Sem token da Meta", "aviso"], desligado: ["Envio desligado", "off"], pendente: ["Pendente", "aviso"], nao_se_aplica: ["Não se aplica", "off"] };
function abaPixel(d, { env, esc, base }) {
  const erro = d.metaMsg && d.metaMsg.erroMsg ? `<div class="alerta">${esc(d.metaMsg.erroMsg)}</div>` : "";
  const config = cartaoConfigPixel(d.pixelCfg || PADRAO, { esc, base, env, pixel: d.pixelMeta || null });
  if (d.uso.erro) return `${erro}${config}${falhou(d.uso, esc)}`;
  const u = d.uso.ok;
  const linhas = u.capi.map((c) => { const [rot, tipo] = CAPI[c.status] || [c.status || "—", "off"]; return `<tr><td>${selo(tipo, esc(rot))}</td><td>${num(c.n)}</td></tr>`; }).join("");
  const pctv = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "—");
  const ligados = [...((d.webhooks && d.webhooks.ok) || []), ...((d.entradas && d.entradas.ok) || [])].filter((x) => x.ativo && x.enviar_compra).length;
  return `${erro}${config}<details class="mc-grupo px-numeros"><summary><span>Números do envio · últimos 30 dias</span></summary><div class="mc-lista">
<p class="ig-sec">Vendas pagas: <b>${num(u.pagos30)}</b> · com UTM: <b>${num(u.comUtm30)}</b> (${pctv(u.comUtm30, u.pagos30)}) · casadas com a visita: <b>${num(u.casou30)}</b> (${pctv(u.casou30, u.pagos30)}) · Compra à Meta: <b>${num(ligados)} enviando</b> (checkouts com a chave ligada)</p>
<div class="tw"><table><thead><tr><th>Situação da Compra</th><th>Vendas pagas</th></tr></thead><tbody>${linhas || `<tr><td colspan="2" class="vazio">Nenhuma venda paga nos últimos 30 dias.</td></tr>`}</tbody></table></div></div></details>`;
}

// Pixel no desenho da UTMify: um card por pixel (resumo + ⋮) e, ao clicar, o painel lateral com uma seção por regra.
// O script /r/v1.js manda os eventos da página; a API de Conversões leva (mesmo id do navegador, a Meta conta uma vez).
const TIPOS_REGRA = { texto: "Contém texto", css: "Contém CSS", url: "Contém URL" };
function cartaoConfigPixel(c, { esc, base, env, pixel = null }) {
  const sel = (nome, valor, ops) => `<select class="ig-input" name="${nome}">${Object.entries(ops).map(([v, t]) => `<option value="${v}"${String(valor) === v ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  const hab = (nome, ligado) => sel(nome, ligado ? "1" : "0", { 1: "Habilitado", 0: "Desabilitado" });
  const campo = (rot, html, dica = "") => `<label class="ig-campo"><span>${rot}</span>${html}${dica ? `<small class="ig-sec">${dica}</small>` : ""}</label>`;
  const linha = (pre, r = { tipo: "texto", valor: "" }) => `<div class="px-linha">${sel(`${pre}_tipo`, r.tipo, TIPOS_REGRA)}<input class="ig-input" name="${pre}_valor" maxlength="120" value="${r.valor ? esc(r.valor) : ""}" placeholder="${r.tipo === "css" ? ".btn-comprar" : r.tipo === "url" ? "/checkout" : "COMPRAR AGORA"}"><button type="button" class="px-tira" data-px-tira aria-label="Tirar regra">×</button></div>`;
  const linhas = (pre, lista) => `<div class="px-linhas" data-px-lista="${pre}">${(lista || []).map((r) => linha(pre, r)).join("")}</div><button type="button" class="ig-btn2 px-mais" data-px-mais="${pre}">+ Adicionar regra de detecção</button><template data-px-modelo="${pre}">${linha(pre)}</template>`;
  const regra = (titulo, corpo) => `<fieldset class="px-regra"><legend>${titulo}</legend>${corpo}</fieldset>`;
  const id = String(env.PIXEL_ID || "");
  const ok = id && env.META_TOKEN;
  const nomePx = pixel ? pixel.nome : "Pixel do servidor";
  const ligados = Object.entries({ pageview: "PageView", lead: "Lead", ic: "InitiateCheckout", addtocart: "AddToCart" }).filter(([k]) => c.eventos[k]).map(([, v]) => v);
  const card = id ? `<article class="ig-item px-card${ok ? "" : " ig-desligado"}" data-ig-abrir="ig-pixel" tabindex="0" role="button" aria-label="Editar o pixel"><div class="ig-item-txt">
<b class="ig-plat">${esc(nomePx)}</b><span>ID: •••${esc(id.slice(-4))}</span><span>Tipo: Meta</span><span>Produto: Qualquer</span>
<span>Status: ${ok ? `<i class="ig-on">Ativado</i>` : `<i class="ig-off">Sem token da API de Conversões</i>`}</span>
<small class="ig-sec">Eventos: ${ligados.join(", ") || "nenhum"} · Purchase: ${c.compra.pendentes ? "pendentes e aprovadas" : "só aprovadas"}</small></div>
<details class="ig-menu"><summary aria-label="Ações do pixel">⋮</summary><div class="ig-menu-lista"><button type="button" data-ig-abrir="ig-pixel">Editar</button>
${pixel ? `<form method="post" action="${base}/meta-conexao" onsubmit="return confirm('Remover este pixel? Os eventos param de ir para a Meta.')"><input type="hidden" name="acao" value="pixel-remover"><button class="ig-perigo">Deletar</button></form>` : ""}</div></details></article>` : "";
  const aviso = "";
  const tokenDica = pixel ? `•••${esc(pixel.token.slice(-4))} (deixe vazio para manter)` : env.META_TOKEN ? "configurado no servidor (deixe vazio para manter)" : "EAA…";
  const campoPixel = regra("Pixel", `${id ? `<p class="ig-sec">O Batfy usa um pixel por vez: colar outro ID e token troca o atual.</p>` : ""}${campo("Nome", `<input class="ig-input" name="pixel_nome" maxlength="80" value="${esc(id ? nomePx : "")}" placeholder="Ex.: Pixel principal" data-ig-foco>`)}
${campo("ID do pixel", `<input class="ig-input" name="pixel_id" inputmode="numeric" maxlength="20" placeholder="${id ? `•••${esc(id.slice(-4))} (deixe vazio para manter)` : "só números"}">`, "No Gerenciador de Eventos, embaixo do nome do pixel.")}
${campo("Token da API de Conversões", `<input class="ig-input" type="password" name="pixel_token" autocomplete="off" placeholder="${tokenDica}">`, `<a href="https://business.facebook.com/events_manager2" target="_blank" rel="noopener">Gerenciador de Eventos</a> → seu pixel → Configurações → API de Conversões → Gerar token de acesso.`)}`);
  const valorPadrao = env.RASTREIO_VALOR_DA_COMPRA === "comissao" ? "comissao" : "total";
  const gaveta = `<aside id="ig-pixel" class="ig-lateral" hidden><div class="ig-lat-caixa" role="dialog" aria-modal="true" aria-label="Editar pixel">
<header class="ig-cab"><h2>Pixel da Meta</h2><button type="button" class="ig-fechar" data-ig-fechar aria-label="Fechar">×</button></header><div class="ig-corpo">${aviso}
<form method="post" action="${base}/pixel" class="px-form">
${campoPixel}
${regra("PageView", campo("Envio de PageView", hab("pageview", c.eventos.pageview), "Cada página aberta com o script."))}
${regra("Regra de Lead", campo("Envio de Lead", hab("lead", c.eventos.lead), "Formulário enviado com e-mail ou telefone. Também liga a venda à visita pelo e-mail quando o checkout não devolve o sck."))}
${regra("Regra de Add To Cart", `${campo("Envio de Add To Cart", hab("addtocart", c.eventos.addtocart))}<p class="px-sub">Regra de detecção</p>${linhas("atc", c.regras.addtocart)}`)}
${regra("Regra de Initiate Checkout", `${campo("Envio de Initiate Checkout", hab("ic", c.eventos.ic))}
${campo("Links de checkout conhecidos", hab("ic_auto", c.regras.icAuto), "Cakto, Kiwify, Hotmart, PerfectPay, TMB e outros contam sozinhos (o sck é posto no link de qualquer jeito).")}
${campo("Detecção automática por palavras-chave", hab("ic_palavras", c.regras.icPalavras), "Botões com “comprar”, “garantir”, “quero”, “finalizar”, “assinar” contam como Initiate Checkout.")}
<p class="px-sub">Regras de detecção extras</p>${linhas("icr", c.regras.ic)}`)}
${regra("Regra de Purchase", `${campo("Configuração de envio", sel("pendentes", c.compra.pendentes ? "1" : "0", { 0: "Apenas vendas aprovadas", 1: "Vendas pendentes e aprovadas" }), "Pendente = Pix ou boleto gerado. A aprovação depois não manda de novo (mesmo pedido, mesmo id). Atenção: Pix que expira não desfaz a Compra na Meta, e no Pix gerado a plataforma costuma não mandar a comissão (vai o valor da venda).")}
${campo("Valor do envio", sel("valor", c.compra.valor || valorPadrao, { total: "Valor da venda", comissao: "Apenas comissão" }))}
<p class="ig-sec">A Compra só vai nos checkouts em que a chave está ligada: <a href="${base}/entradas?aba=webhooks">Webhooks → ⋮ → Mandar a Compra à Meta</a>.</p>`)}
${regra("Envio de IP nos eventos", campo("IP", sel("ip", c.compra.ip, { visita: "Enviar o IP da visita (IPv6 se houver, senão IPv4)", nenhum: "Não enviar IP" })))}
${regra("Pixel no navegador", campo("Disparar também o pixel no navegador", hab("navegador", c.navegador), "Só se a página ainda NÃO tem o pixel da Meta. Usa o mesmo id de evento: a Meta conta uma vez."))}
<div class="ig-acoes"><button type="button" class="ig-btn2" data-ig-fechar>Cancelar</button><button class="ig-btn" type="submit">Salvar Dados</button></div></form></div></div></aside>
`;
  return `<style>${CSS_CONEXAO}</style><section class="mc-bloco"><header class="mc-cab"><h2>Pixels</h2></header><div class="mc-corpo"><p class="mc-rot">Utilize Pixels para aumentar a inteligência das campanhas:</p>
${card ? `<div class="ig-lista">${card}</div>` : `<p class="mc-vazio">Nenhum pixel ainda.</p>`}<button type="button" class="ig-btn" data-ig-abrir="ig-pixel">Adicionar Pixel</button></div></section>${gaveta}`;
}

// ---------- aba UTMs ----------
// Padrão da UTMify para o Facebook (opção "Outra"). O painel também entende nome|id em cada campo.
export const UTM_META = "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}";
// Hotmart não repassa utm_*: o mesmo pacote vai no xcod, separado por hQwK21wXxR (o webhook da Hotmart lê assim).
export const UTM_XCOD = "&xcod=FBhQwK21wXxR{{campaign.name}}|{{campaign.id}}hQwK21wXxR{{adset.name}}|{{adset.id}}hQwK21wXxR{{ad.name}}|{{ad.id}}hQwK21wXxR{{placement}}";

const codigo = (titulo, texto, valor, esc) => `<div class="ig-codigo"><h3>${titulo}</h3><p class="ig-sec" style="margin:0">${texto}</p><pre>${esc(valor)}</pre><button type="button" class="ig-btn2" data-copiar="${esc(valor)}">Copiar</button></div>`;

function abaUtms(d, { host, esc }) {
  const script = `<script src="https://${host}/r/v1.js" async></script>`;
  return `<div class="ig-grade"><section class="ig-cartao"><header class="ig-cab"><h2>Script de rastreio</h2></header><div class="ig-corpo">
<p class="ig-sec">Cole no &lt;head&gt; de todas as páginas de venda (antes do checkout). Ele grava a visita, conta o funil e põe o código da visita e as UTMs nos links do checkout (Cakto, Kiwify, Hotmart, PerfectPay, TMB e outros). Link de outro checkout: acrescente <code>data-batfy</code> no &lt;a&gt;.</p>
${codigo("Script", "Um só para todas as páginas.", script, esc)}
</div></section>
<section class="ig-cartao"><header class="ig-cab"><h2>Códigos de UTM · Facebook</h2></header><div class="ig-corpo">
<p class="ig-sec">Cole em “Parâmetros de URL” de cada anúncio da Meta.</p>
${codigo("Padrão", "Leva campanha, conjunto, anúncio e posicionamento, com nome e id. O painel casa a venda pelo id.", UTM_META, esc)}
${codigo("Vende pela Hotmart? Acrescente", "A Hotmart não repassa utm_*; o mesmo pacote vai no xcod.", UTM_XCOD, esc)}
</div></section>
<section class="ig-cartao"><header class="ig-cab"><h2>Gerar UTMs orgânicas</h2></header><div class="ig-corpo"><p class="ig-sec">Link para bio, stories, YouTube ou WhatsApp, com <code>utm_medium=organico</code>: a venda aparece com origem, mas não conta como anúncio pago.</p>
<form class="form-linha" id="gerar-utm" onsubmit="return false"><input class="ig-input" name="url" value="https://${esc(host)}/" aria-label="Página" required>
<select class="ig-input" name="rede" aria-label="Rede"><option value="ig">Instagram</option><option value="yt">YouTube</option><option value="tiktok">TikTok</option><option value="wpp">WhatsApp</option><option value="email">E-mail</option></select>
<input class="ig-input" name="nome" placeholder="Nome (ex.: bio, stories-0412)" aria-label="Nome do link" maxlength="60"></form><div id="utm-saida" class="linha-url"></div></div></section></div>
<script>(()=>{const f=document.getElementById("gerar-utm"),s=document.getElementById("utm-saida");const g=()=>{let u;try{u=new URL(f.url.value)}catch{s.textContent="URL inválida";return}
const n=(f.nome.value||"link").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"link";
u.searchParams.set("utm_source",f.rede.value);u.searchParams.set("utm_medium","organico");u.searchParams.set("utm_campaign",n);
s.innerHTML='<span class="copia"><code></code><button type="button" class="b2">Copiar</button></span>';s.querySelector("code").textContent=u.href;s.querySelector("button").dataset.copiar=u.href};f.addEventListener("input",g);g()})()</script>`;
}

export function htmlIntegracoes(d, { aba, base, host, esc, env, novo, criado = null }) {
  if (!ABAS[aba]) aba = ABA_PADRAO;
  const abas = Object.entries(ABAS).map(([k, rot]) => `<a href="${base}/entradas?aba=${k}" class="${k === aba ? "on" : ""}"${k === aba ? ' aria-current="page"' : ""}>${rot}</a>`).join("");
  const ctx = { base, host, esc, env, novo, criado, agora: d.agora };
  const corpo = { anuncios: abaAnuncios, webhooks: abaWebhooks, utms: abaUtms, pixel: abaPixel, whatsapp: abaWhatsapp, testes: abaTestes }[aba](d, ctx);
  return `<style>${CSS_IG}</style><div class="pagina"><div class="titulo"><div><h1>Integrações</h1><p class="mut">De onde vêm as vendas, o gasto e para onde vão os eventos</p></div></div>
<nav class="abas ig-abas" aria-label="Integrações">${abas}</nav>${corpo}</div>${SCRIPT_IG}
<script>document.addEventListener("click",async(e)=>{const b=e.target.closest("[data-copiar]");if(!b||!b.dataset.copiar)return;const t=b.dataset.rotulo||(b.dataset.rotulo=b.textContent);try{await navigator.clipboard.writeText(b.dataset.copiar);b.textContent="Copiado ✓"}catch{b.textContent="Selecione e copie"}setTimeout(()=>b.textContent=t,1600)});</script>`;
}

// ---------- ações da aba Webhooks: POST /painel/<token>/webhooks ----------
// Devolve uma Response (JSON para o painel lateral, 303 para os formulários) ou { criado } para a tela mostrar a URL sem JS.
export async function acaoWebhooks(req, env, url, base) {
  const voltar = () => new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=webhooks` } });
  if (req.method !== "POST") return voltar();
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== url.host) return new Response("origem inválida", { status: 403 });
  const querJson = (req.headers.get("accept") || "").includes("application/json");
  const f = await req.formData();
  const acao = String(f.get("acao") || "");
  const id = String(f.get("id") || "").slice(0, 64);
  if (acao === "criar") {
    const plataforma = String(f.get("plataforma") || "");
    if (!PLATAFORMAS[plataforma]) return querJson ? Response.json({ ok: false, erro: "plataforma não suportada" }, { status: 400 }) : voltar();
    const nome = String(f.get("nome") || "").trim().slice(0, 60) || PLATAFORMAS[plataforma].nome;
    // Sem chave, qualquer um que descobrir a URL manda venda falsa: a chave é obrigatória.
    if (!String(f.get("token") || "").trim()) return querJson ? Response.json({ ok: false, erro: "falta a chave da plataforma" }, { status: 400 }) : voltar();
    const criado = await banco(env, "webhook-criar", { nome, plataforma, tokenPlataforma: String(f.get("token") || "") });
    if (querJson) return Response.json({ ok: true, id: criado.id, nome: criado.nome, plataforma, url: `https://${url.host}/wh/${criado.id}` }, { headers: { "cache-control": "no-store" } });
    return { criado };
  }
  if (acao === "ativar" || acao === "desativar") await banco(env, "webhook-ativo", { id, ativo: acao === "ativar" });
  else if (acao === "compra-ligar" || acao === "compra-desligar") await banco(env, "webhook-compra", { id, ligado: acao === "compra-ligar" });
  else if (acao === "renomear") await banco(env, "webhook-renomear", { id, nome: String(f.get("nome") || "") });
  else if (acao === "apagar") await banco(env, "webhook-apagar", { id });
  else return querJson ? Response.json({ ok: false, erro: "ação desconhecida" }, { status: 400 }) : voltar();
  return querJson ? Response.json({ ok: true }) : voltar();
}
