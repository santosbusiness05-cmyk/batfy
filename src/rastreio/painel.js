// Painel no layout da UTMify (menu lateral + telas), mesmo token do painel antigo:
//   /painel/<token>            — Resumo (cartões, países, funil, pagamento, horário, produto)
//   /painel/<token>/criativos  — tabela de criativos da Meta (a do painel antigo)
//   /painel/<token>/pedidos    — vendas de todas as entradas, com a origem (UTMs) e o envio à Meta
//   /painel/<token>/entradas   — tokens para checkouts mandarem vendas no formato da UTMify
import { comecarFacebook } from "./conector-meta.js";
import { acaoWhatsapp, lerConexaoWhatsapp, lerNumerosWhatsapp, centralDoWhatsapp } from "./whatsapp-zernio.js";
import { banco } from "./objeto.js";
import { funilAbaixoDoRoi, metaDoFiltro } from "./resumo.js";
import { PERIODOS_RESUMO, diasDoPeriodo, diasEntre, intervaloDosDias, FONTES, CSS_RESUMO, LAYOUT_PADRAO, intervaloDoPeriodo, filtrarPedidos, montarResumo, aplicarHistorico, dadosMetaDoPeriodo, ehTeste, htmlResumo, catalogo, limparLayout } from "./resumo.js";
import { guardarGasto, somarGasto, contasDosDias, campanhasDaConta, vendaEhDaConta } from "./gasto.js";
import { atualizarGasto } from "./leitor-meta.js";
import { ABAS, ABA_PADRAO, dadosIntegracoes, htmlIntegracoes, acaoWebhooks } from "./integracoes.js";
import { CSS_VISUAL, telaDeErro } from "./visual.js";
import { lerFiltrosPedidos, intervaloPedidos, montarPedidos, htmlPedidosUtmify, CSS_PEDIDOS } from "./pedidos.js";
import { CSS_BARRA, dadosBarra, htmlBarra } from "./faturamento.js";
import { CSS_MENU, SCRIPT_TEMA, FAVICON, NOME, casca } from "./menu.js";
import { montarMeta, htmlMeta, lerSelecao, CSS_META } from "./meta.js";
import { acaoMeta } from "./acoes-meta.js";
import { salvarConfig } from "./pixel.js";
import { testarPagina, testarEvento } from "./testes-integracao.js";
import { htmlEventos, CSS_EVENTOS } from "./eventos.js";
import { anunciosPorDia, gastoPorDia } from "./gasto.js";
import { periodoAnterior, resumoAnterior, vendasAoVivo, aoVivoItens } from "./resumo.js";
import { lerPerfis, lerPixel, salvarConexaoMeta } from "./conexao-meta.js";
import { CSS_TELAS, montarCampanhas, montarContas, montarUtms, montarRelatorio, htmlCampanhas, htmlUtms, htmlRelatorios, csv } from "./telas.js";

const FUSO_MS = -3 * 3600 * 1000; // Brasília (sem horário de verão)
const PERIODOS = { hoje: "Hoje", "7d": "7 dias", "30d": "30 dias", total: "Total" };
const STATUS = { pago: ["Pago", "pos"], aguardando: ["Aguardando", ""], recusado: ["Recusado", "neg"], reembolsado: ["Reembolsado", "neg"], chargeback: ["Chargeback", "neg"] };
const META = { enviado: "Enviado", fluxo_atual: "Enviado (fluxo atual)", pendente: "Pendente", falhou: "Falhou", sem_token: "Sem token da Meta", desligado: "Desligado", nao_se_aplica: "—" };
const PROVEDORES = ["cakto", "tmb", "kiwify", "hotmart", "perfectpay", "outro"];

const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = (ms) => new Date(ms + FUSO_MS).toISOString().slice(5, 16).replace("T", " ").replace(/^(\d\d)-(\d\d)/, "$2/$1");

function inicioDoPeriodo(p, agora = Date.now()) {
  if (p === "total") return 0;
  const hojeLocal = Math.floor((agora + FUSO_MS) / 86400000) * 86400000 - FUSO_MS;
  return p === "7d" ? hojeLocal - 6 * 86400000 : p === "30d" ? hojeLocal - 29 * 86400000 : hojeLocal;
}

export function resumoPedidos(pedidos) {
  const pagos = pedidos.filter((p) => p.status === "pago");
  const fat = pagos.reduce((s, p) => s + p.total_cents, 0);
  const comOrigem = pagos.filter((p) => p.atribuicao && (p.atribuicao.utm_source || p.atribuicao.utm_campaign));
  const campanhas = new Map();
  for (const p of pagos) {
    const nome = (p.atribuicao && p.atribuicao.utm_campaign) || "(sem origem)";
    const c = campanhas.get(nome) || { nome, vendas: 0, cents: 0 };
    c.vendas += 1;
    c.cents += p.total_cents;
    campanhas.set(nome, c);
  }
  return {
    fat, pagos: pagos.length, ticket: pagos.length ? Math.round(fat / pagos.length) : 0,
    aguardando: pedidos.filter((p) => p.status === "aguardando").length,
    reembolsos: pedidos.filter((p) => p.status === "reembolsado" || p.status === "chargeback").length,
    comOrigem: comOrigem.length,
    campanhas: [...campanhas.values()].sort((a, b) => b.cents - a.cents),
  };
}

function topo(base, esc, ativo, titulo, sub) {
  return `<div class="top"><div><h1>${esc(titulo)}</h1><span class="mut">${esc(sub)}</span></div></div>`;
}

export function htmlPedidos(pedidos, periodo, base, esc) {
  const r = resumoPedidos(pedidos);
  const pct = r.pagos ? Math.round((r.comOrigem / r.pagos) * 100) : 0;
  const k = (rot, val, peq = "") => `<div class="k"><span>${rot}</span><b>${val}</b><small>${peq}</small></div>`;
  const filtros = Object.entries(PERIODOS).map(([p, rot]) => `<a class="${p === periodo ? "on" : ""}" href="${base}/pedidos?p=${p}">${rot}</a>`).join("");
  const MOSTRA = 500, lista = pedidos.slice(0, MOSTRA);
  const linhas = lista.map((p) => {
    const [st, cls] = STATUS[p.status] || [p.status, ""];
    const a = p.atribuicao || {};
    const origem = a.utm_source || a.utm_campaign ? `${esc(a.utm_source)}<small>${esc(a.utm_campaign)} · ${esc(a.utm_content)}</small>` : `<span class="mut">sem origem</span>`;
    const produto = (p.produtos && p.produtos[0] && p.produtos[0].nome) || "";
    const meta = META[p.capi_status] || p.capi_status;
    return `<tr><td>${dataHora(p.criado_em)}</td><td class="nome">${esc(p.cliente_nome)}<small>${esc(p.plataforma)} · ${esc(p.metodo)}</small></td>
<td>${esc(produto)}</td><td><b>${reais(p.total_cents)}</b></td><td><span class="tag ${cls}">${st}</span></td>
<td class="nome">${origem}</td><td>${p.casou_por ? `<span class="tag pos">${p.casou_por === "lead" ? "formulário" : "visita"}</span>` : `<span class="mut">—</span>`}</td><td>${esc(meta)}</td></tr>`;
  }).join("");
  const camp = r.campanhas.map((c) => `<tr><td class="cria">${esc(c.nome)}</td><td>${c.vendas}</td><td><b>${reais(c.cents)}</b></td></tr>`).join("");
  return `<div class="wrap">${topo(base, esc, "pedidos", "Vendas", "Vendas de todos os checkouts, com a origem de cada uma")}
<div class="per" style="margin-bottom:14px">${filtros}</div>
<div class="kpis">${k("Faturamento aprovado", reais(r.fat))}${k("Vendas pagas", r.pagos)}${k("Ticket médio", reais(r.ticket))}${k("Aguardando (Pix/boleto)", r.aguardando)}${k("Reembolsos", r.reembolsos)}${k("Com origem (UTM)", `${pct}%`, `${r.comOrigem} de ${r.pagos}`)}</div>
<div class="card"><h2>Por campanha</h2><div class="tw"><table><tr><th>Campanha</th><th>Vendas</th><th>Faturamento</th></tr>${camp || `<tr><td colspan="3" class="mut">Nenhuma venda paga no período.</td></tr>`}</table></div></div>
<div class="card"><h2>Pedidos (${pedidos.length > MOSTRA ? `mostrando os ${MOSTRA} mais recentes de ${pedidos.length}` : pedidos.length})</h2><div class="tw"><table><tr><th>Data</th><th>Cliente</th><th>Produto</th><th>Valor</th><th>Status</th><th>Origem</th><th>Casou</th><th>Meta</th></tr>${linhas || `<tr><td colspan="8" class="mut">Nenhum pedido no período.</td></tr>`}</table></div></div>
<div class="rod"><span>Datas em horário de Brasília.</span><span>"Casou" = a venda foi ligada à visita da página (pixel com fbp/fbc/IP).</span></div></div>`;
}

export function htmlEntradas(entradas, base, esc, host, novo) {
  const linhas = entradas.map((e) => `<tr class="${e.ativo ? "" : "off"}"><td class="cria">${esc(e.nome)}</td><td>${esc(e.provedor)}</td><td>${dataHora(e.criado_em)}</td>
<td>${e.ativo ? `<form method="post" style="margin:0"><input type="hidden" name="acao" value="desativar"><input type="hidden" name="id" value="${esc(e.id)}"><button>Desativar</button></form>` : "desativada"}</td></tr>`).join("");
  const opcoes = PROVEDORES.map((p) => `<option>${p}</option>`).join("");
  const aviso = novo ? `<div class="card" style="border-color:#1f6feb"><h2>Token criado — copie agora, ele não aparece de novo</h2>
<p><code style="font-size:15px;user-select:all">${esc(novo)}</code></p>
<p class="mut">No checkout, no lugar da UTMify: URL <code>https://${esc(host)}/api-credentials/orders</code>, cabeçalho <code>x-api-token</code> com o token acima. O JSON é o mesmo da UTMify.</p></div>` : "";
  return `<div class="wrap">${topo(base, esc, "entradas", "Integrações", "Tokens para os checkouts mandarem vendas (mesmo formato da UTMify)")}${aviso}
<div class="card"><h2>Nova integração</h2><form method="post" style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="acao" value="criar">
<input name="nome" required maxlength="60" placeholder="Nome (ex.: TMB principal)"><select name="provedor">${opcoes}</select><button>Criar token</button></form>
<p class="mut" style="margin:10px 0 0">A Cakto já entra sozinha pelo webhook que existe hoje; não precisa de token.</p></div>
<div class="card"><h2>Integrações</h2><div class="tw"><table><tr><th>Nome</th><th>Provedor</th><th>Criada</th><th></th></tr>${linhas || `<tr><td colspan="4" class="mut">Nenhuma ainda.</td></tr>`}</table></div></div></div>`;
}

const CSS_UTMIFY = `body{background:#131a2b;color:#e8edf7;padding:0;font-family:Inter,system-ui,sans-serif}
.side{position:fixed;inset:0 auto 0 0;width:62px;background:#0f1524;border-right:1px solid #222c42;display:flex;flex-direction:column;align-items:center;padding:14px 0;gap:6px;z-index:5}
.side .logo{width:36px;height:36px;border-radius:8px;background:#1a5fe0;color:#fff;font-weight:800;display:grid;place-items:center;margin-bottom:14px}
.side a{width:40px;height:40px;border-radius:8px;display:grid;place-items:center;color:#8f9bb3;position:relative}.side a.on,.side a:hover{background:#1a5fe0;color:#fff}
.side svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}
.side a span{display:none;position:absolute;left:48px;background:#0f1524;border:1px solid #2a3550;padding:4px 10px;border-radius:6px;white-space:nowrap;font-size:12px;color:#fff}.side a:hover span{display:block}
.main{margin-left:62px;padding:16px 20px}.hd{background:#1f2940;border:1px solid #2a3550;border-radius:8px;padding:14px 16px;display:flex;justify-content:space-between;margin-bottom:16px}.hd span{color:#8f9bb3;font-size:12px}
.wrap{max-width:none}.k,.card{background:#1f2940;border-color:#2a3550;border-radius:8px}.per a{border-color:#2a3550}.per a.on{background:#1a5fe0;border-color:#1a5fe0}
th{border-color:#2a3550}td{border-color:#263149}.fu-band{background:#131a2b}.fc,.fd{border-color:#2a3550}
input,select,button{background:#131a2b;color:#e8edf7;border:1px solid #2a3550;border-radius:6px;padding:8px 12px;font:inherit}button{background:#1a5fe0;border-color:#1a5fe0;cursor:pointer}code{background:#131a2b;padding:2px 6px;border-radius:6px}
@media(min-width:2200px){body{font-size:16px}.main{padding:24px 32px}.uv{font-size:28px!important}}
@media(max-width:700px){.side{inset:auto 0 0 0;width:auto;height:58px;flex-direction:row;justify-content:space-around;padding:0 8px;border-right:0;border-top:1px solid #222c42}
.side .logo{display:none}.side a span{display:none!important}.main{margin-left:0;padding:10px 10px 72px}.hd{padding:10px 12px}.hd span{display:none}
.top{flex-direction:column;align-items:flex-start}.per{display:flex;flex-wrap:wrap;gap:6px}.per a{margin-left:0}h1{font-size:18px}}`;

function pagina(html, css, titulo, base, ativo, refresh = false) {
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">${refresh ? '<meta http-equiv="refresh" content="60">' : ""}<title>${titulo} · ${NOME}</title><link rel="icon" href="${FAVICON}">${SCRIPT_TEMA}
<style>${css}${CSS_UTMIFY}${CSS_RESUMO}${CSS_VISUAL}${CSS_BARRA}${CSS_TELAS}${CSS_META}${CSS_EVENTOS}${CSS_PEDIDOS}${CSS_MENU}</style><body>${casca(base, ativo, html)}</body></html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

const hora = (ms) => (ms ? new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null);

async function telaResumo(env, url, base, esc, css) {
  const q = url.searchParams;
  // Personalizado: de/ate viram "de_ate" (diasDoPeriodo entende); sem datas válidas abre nos últimos 7 dias.
  let pResumo = PERIODOS_RESUMO[q.get("p")] ? q.get("p") : "hoje";
  if (q.get("p") === "personalizado") { const sete = diasDoPeriodo("7d"); const de = q.get("de") || sete[sete.length - 1], ateD = q.get("ate") || sete[0]; pResumo = diasEntre(de, ateD) ? `${de}_${ateD}` : `${sete[sete.length - 1]}_${sete[0]}`; }
  const filtros = { p: pResumo, fonte: FONTES[q.get("fonte")] ? q.get("fonte") : "", plataforma: q.get("plataforma") || "", produto: q.get("produto") || "", conta: /^\d{1,25}$/.test(q.get("conta") || "") ? q.get("conta") : "" };
  const { desde, ate } = intervaloDoPeriodo(filtros.p);
  const [todos, meta] = await Promise.all([banco(env, "pedidos", { desde, ate, limite: 20000 }), dadosMetaDoPeriodo(env, filtros.p)]);
  const validos = todos.filter((p) => !ehTeste(p));
  const listas = { plataformas: [...new Set(validos.map((p) => p.plataforma))].sort(), produtos: [...new Set(validos.flatMap((p) => (p.produtos || []).map((x) => x.nome)))].sort(), contas: contasDosDias(meta.dias) };
  // Conta de anúncio: vendas cuja utm_campaign é de uma campanha dela, e só o gasto dela.
  const daConta = (dias) => { if (!filtros.conta) return null; const cc = campanhasDaConta(dias, filtros.conta); return (p) => vendaEhDaConta(p, cc); };
  const filtrados = filtrarPedidos(todos, { ...filtros, daConta: daConta(meta.dias) });
  // Gasto: só das campanhas do produto filtrado. Fonte "outras"/"sem origem" não tem gasto de anúncio.
  const g = somarGasto(meta.dias, { produto: filtros.produto, pedidosDoProduto: filtrados, conta: filtros.conta });
  // Funil (Meta Ads): cliques das campanhas do produto filtrado (ou de todas) e visitas/checkout/Pix que o script de rastreio contou.
  const metaUsada = metaDoFiltro(g, meta.funil, filtros);
  let r = montarResumo(filtrados, metaUsada, Number(env.RASTREIO_IMPOSTO_PCT) || 0);
  // Comparar com o período anterior do mesmo tamanho (não vale para "Máximo")
  const ant = periodoAnterior(filtros.p);
  if (ant) {
    try {
      const [todosA, diasA] = await Promise.all([banco(env, "pedidos", { desde: ant.desde, ate: ant.ate, limite: 20000 }), gastoPorDia(env, ant.dias)]);
      const filtA = filtrarPedidos(todosA, { ...filtros, daConta: daConta(diasA) });
      const gA = somarGasto(diasA, { produto: filtros.produto, pedidosDoProduto: filtA, conta: filtros.conta });
      const rA = montarResumo(filtA, { gasto: metaUsada.info.semAnuncio ? 0 : gA.gasto }, Number(env.RASTREIO_IMPOSTO_PCT) || 0);
      r.anterior = resumoAnterior(rA, ant);
    } catch (e) { console.error("anterior", e && e.message); }
  }
  // Máximo sem filtro = mesmo total da barra do topo (faturamento informado + vendas depois)
  if (filtros.p === "total" && !filtros.fonte && !filtros.plataforma && !filtros.produto && !filtros.conta) {
    const [informado, gastoInformado] = await Promise.all([env.VISITAS.get("faturamento:informado", "json"), env.VISITAS.get("gasto:informado", "json")]);
    if (informado) {
      const depoisCents = Number(await banco(env, "faturamento-desde", { desde: informado.ate })) || 0;
      const diaAte = new Date(informado.ate - 3 * 3600000 - 1).toISOString().slice(0, 10);
      const gastoDepoisCents = Math.round(meta.dias.filter((d) => d.dia > diaAte).reduce((s2, d) => s2 + (Number(d.gasto) || 0), 0) * 100);
      r = aplicarHistorico(r, { informado, depoisCents, gastoInformado, gastoDepoisCents });
    }
  }
  r.aoVivo = vendasAoVivo((await banco(env, "pedidos", { desde: Date.now() - 3 * 86400000, limite: 300 }).catch(() => [])).filter((p) => !ehTeste(p)));
  if (q.has("json")) return Response.json({ filtros, resumo: r }, { headers: { "cache-control": "no-store" } });
  const atualizado = g.recebido ? `Gasto atualizado às ${hora(g.recebido)}` : "Atualizado agora mesmo";
  const salvo = (await env.VISITAS.get(`painel:layout:${url.host}`, "json")) || {};
  const layouts = salvo.funilAbaixo ? { desktop: salvo.desktop || LAYOUT_PADRAO.desktop, mobile: salvo.mobile || LAYOUT_PADRAO.mobile }
    : { desktop: salvo.desktop ? funilAbaixoDoRoi(salvo.desktop) : LAYOUT_PADRAO.desktop, mobile: salvo.mobile ? funilAbaixoDoRoi(salvo.mobile) : LAYOUT_PADRAO.mobile };
  return pagina(htmlResumo(r, filtros, listas, esc, atualizado, layouts, `${base}/layout`, `${base}/ao-vivo`), css, "Resumo", base, "resumo", false);
}

// Meta (campanhas/contas), UTMs e Relatórios: pedidos do período + gasto por campanha do KV. ?csv=1 exporta.
async function telaRelatorio(env, url, base, esc, css, sub) {
  const q = url.searchParams;
  // Criativos = Meta no nível Anúncios (com miniaturas), na própria página e com "Criativos" marcado no menu
  const ehCriativos = sub === "criativos";
  if (ehCriativos) sub = "campanhas";
  const padrao = sub === "relatorios" ? "7d" : "hoje";
  // Meta Ads aceita período personalizado (de/ate); sem datas válidas abre com os últimos 7 dias preenchidos.
  let custom = null, de = "", ateDia = "";
  if (sub === "campanhas" && q.get("p") === "personalizado") {
    const sete = diasDoPeriodo("7d");
    de = q.get("de") || sete[sete.length - 1]; ateDia = q.get("ate") || sete[0];
    custom = diasEntre(de, ateDia) || diasEntre((de = sete[sete.length - 1]), (ateDia = sete[0]));
  }
  const p = custom ? "personalizado" : PERIODOS_RESUMO[q.get("p")] ? q.get("p") : padrao;
  const { desde, ate } = custom ? intervaloDosDias(custom) : intervaloDoPeriodo(p);
  const [todos, meta] = await Promise.all([banco(env, "pedidos", { desde, ate, limite: 20000 }), dadosMetaDoPeriodo(env, p)]);
  const pedidos = todos.filter((x) => !ehTeste(x));
  const dias = meta.dias || [];
  const ctx = { base, esc, periodos: PERIODOS_RESUMO };
  const csvHref = (() => { const u = new URL(url); u.searchParams.set("csv", "1"); return esc(u.pathname + u.search); })();
  const baixar = (nome, corpo) => new Response(corpo, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${nome}-${p}.csv"`, "cache-control": "no-store" } });
  if (sub === "campanhas") {
    // Meta Ads no padrão da UTMify: Contas → Campanhas → Conjuntos → Anúncios (meta.js)
    const nivel = { contas: 1, campanhas: 1, conjuntos: 1, anuncios: 1 }[q.get("nivel")] ? q.get("nivel") : q.get("aba") === "contas" ? "contas" : ehCriativos ? "anuncios" : "campanhas";
    const filtros = { p, de, ate: ateDia, nivel, conta: q.get("conta") || "", produto: (q.get("produto") || "").slice(0, 120), nome: (q.get("nome") || "").slice(0, 80), status: q.get("status") || "", sel: lerSelecao(q) };
    if (filtros.conta && !filtros.sel.contas.length) filtros.sel.contas = [filtros.conta];
    const [adsDias, est, acoes] = await Promise.all([anunciosPorDia(env, custom || diasDoPeriodo(p)), env.VISITAS.get("meta:estrutura", "json"), env.VISITAS.get("meta:acoes", "json")]);
    const d = montarMeta(adsDias, est, pedidos, { nivel, sel: filtros.sel, status: filtros.status, nome: filtros.nome, produto: filtros.produto, movimento: p !== "total" });
    return pagina(htmlMeta(d, { ...ctx, periodos: { ...PERIODOS_RESUMO, personalizado: "Personalizado" }, filtros, recebido: est && est.recebido, acoes: acoes || [], temToken: !!env.META_ADS_TOKEN }), css, ehCriativos ? "Criativos" : "Campanhas", base, ehCriativos ? "criativos" : "campanhas");
  }
  if (sub === "utms") {
    const filtros = { p, agrupar: q.get("agrupar") || "utm_campaign", texto: (q.get("texto") || "").slice(0, 80) };
    const d = montarUtms(pedidos, dias, filtros);
    if (q.has("csv")) return baixar("utms", csv([[d.campo, (x) => x.nome]], d.linhas, ["vendas", "cpa", "gasto", "fat", "lucro", "roas", "margem", "roi", "cpc", "ctr", "cpm", "impressoes", "cliques"]));
    return pagina(htmlUtms(d, { ...ctx, filtros, csvHref }), css, "UTMs", base, "utms");
  }
  const filtros = { p, por: q.get("por") === "hora" ? "hora" : "dia", todas: q.get("colunas") === "todas" };
  const linkTodas = (() => { const u = new URL(url); if (filtros.todas) u.searchParams.delete("colunas"); else u.searchParams.set("colunas", "todas"); return esc(u.pathname + u.search); })();
  const d = montarRelatorio(pedidos, dias, [], { por: filtros.por, listaDias: diasDoPeriodo(p) });
  if (q.has("csv")) return baixar("relatorio", filtros.por === "hora" ? csv([["hora", (x) => x.chave]], d.linhas, ["vendas", "fat"]) : csv([["data", (x) => x.chave]], d.linhas, ["vendas", "cpa", "gasto", "fat", "lucro", "roas", "margem", "roi", "cpc", "ctr", "cpm", "impressoes", "cliques"]));
  return pagina(htmlRelatorios(d, { ...ctx, filtros, csvHref, linkTodas }), css, "Relatórios", base, "relatorios");
}

// POST /painel/<t>/layout — guarda os cartões escolhidos (computador e celular).
async function salvarLayout(req, env, url) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== url.host) return new Response("origem inválida", { status: 403 });
  let d;
  try { d = JSON.parse((await req.text()).slice(0, 20000)); } catch { return new Response("json inválido", { status: 400 }); }
  const ids = Object.keys(catalogo(montarResumo([], {}), (x) => String(x)));
  const novo = { desktop: limparLayout(d.desktop, ids), mobile: limparLayout(d.mobile, ids), funilAbaixo: true };
  if (!novo.desktop && !novo.mobile) return new Response("layout vazio", { status: 400 });
  await env.VISITAS.put(`painel:layout:${url.host}`, JSON.stringify(novo));
  return Response.json({ ok: true });
}

// Criativos = nível Anúncios da tela Campanhas (gasto por anúncio lido da Meta + vendas de cada um).
// Chamado pelo painel() do worker.js depois de conferir o token. Devolve null quando o painel antigo deve responder.
// POST /painel/<t>/meta-ler: lê o gasto da Meta agora (desde = data opcional, até 3 anos). Formulário volta à aba Anúncios.
async function lerMetaAgora(req, env, url, base) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== url.host) return new Response("origem inválida", { status: 403 });
  const f = await req.formData().catch(() => null);
  const desde = String((f && f.get("desde")) || "");
  const limite = new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10);
  const r = await atualizarGasto(env, /^\d{4}-\d{2}-\d{2}$/.test(desde) ? { desde: desde < limite ? limite : desde } : {});
  if ((req.headers.get("accept") || "").includes("application/json")) return Response.json(r, { status: r.ok ? 200 : 502 });
  return new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=anuncios` } });
}

export async function rotaPainelRastreio(req, env, url, token, sub, esc, css) {
  try {
    const r = await rotaInterna(req, env, url, token, sub, esc, css);
    if (!r || r.status !== 200 || !String(r.headers.get("content-type")).startsWith("text/html")) return r;
    // barra de faturamento no topo; se falhar, a tela abre sem ela
    const barra = await dadosBarra(env).then((b) => htmlBarra(b, `/painel/${esc(token)}`, esc)).catch((e) => { console.error("barra", e && e.message); return ""; });
    return new Response((await r.text()).replace("<!--barra-->", barra), { status: 200, headers: r.headers });
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 200);
    console.error("painel rastreio", sub, msg);
    if (req.method === "POST" || url.searchParams.has("json")) return Response.json({ erro: msg }, { status: 500 });
    const base = `/painel/${esc(token)}`;
    const r = pagina(telaDeErro("Não consegui abrir esta tela agora", esc(msg), base), css, "Erro", base, sub || "resumo");
    return new Response(r.body, { status: 500, headers: r.headers });
  }
}

async function rotaInterna(req, env, url, token, sub, esc, css) {
  if (!["", "resumo", "criativos", "pedidos", "entradas", "layout", "gasto", "campanhas", "utms", "relatorios", "eventos", "ao-vivo", "meta-acao", "meta-ler", "webhooks", "pixel", "testar-pagina", "testar-evento", "meta-conexao", "meta-facebook", "whatsapp"].includes(sub)) return null;
  if (!env.RASTREIO) return sub === "" ? null : new Response("Rastreio desligado neste Worker", { status: 503 });
  if (sub === "" && url.searchParams.has("json") && !url.searchParams.has("p")) return null; // JSON antigo do painel
  const base = `/painel/${esc(token)}`;
  if (sub === "layout" && req.method === "POST") return salvarLayout(req, env, url);
  if (sub === "gasto") return req.method === "POST" ? guardarGasto(req, env) : new Response("use POST", { status: 405 });
  if (sub === "ao-vivo") {
    const vendas = vendasAoVivo((await banco(env, "pedidos", { desde: Date.now() - 3 * 86400000, limite: 300 })).filter((p) => !ehTeste(p)));
    return Response.json({ vendas, html: aoVivoItens(vendas, esc) }, { headers: { "cache-control": "no-store" } });
  }
  if (sub === "eventos") {
    const q = url.searchParams;
    const filtros = { p: PERIODOS_RESUMO[q.get("p")] ? q.get("p") : "hoje", origem: (q.get("origem") || "").slice(0, 60), resultado: (q.get("resultado") || "").slice(0, 20) };
    const { desde, ate } = intervaloDoPeriodo(filtros.p);
    const d = await banco(env, "eventos", { desde, ate, origem: filtros.origem, resultado: filtros.resultado, limite: 500 });
    return pagina(htmlEventos(d, { base, esc, filtros, periodos: PERIODOS_RESUMO }), css, "Eventos", base, "eventos");
  }
  if (sub === "meta-conexao") return req.method === "POST" ? salvarConexaoMeta(req, env, url, base) : new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=anuncios` } });
  if (sub === "meta-facebook") return req.method === "POST" ? comecarFacebook(req, env, url, base) : new Response("use POST", { status: 405 });
  if (sub === "whatsapp") return req.method === "POST" ? acaoWhatsapp(req, env, url, base) : new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=whatsapp` } });
  if (sub === "meta-ler") return req.method === "POST" ? lerMetaAgora(req, env, url, base) : new Response("use POST", { status: 405 });
  if (sub === "testar-pagina") return req.method === "POST" ? testarPagina(req, env, url, base) : new Response("use POST", { status: 405 });
  if (sub === "testar-evento") return req.method === "POST" ? testarEvento(req, env, url, base) : new Response("use POST", { status: 405 });
  if (sub === "pixel") return req.method === "POST" ? salvarConfig(req, env, url, base) : new Response("use POST", { status: 405 });
  if (sub === "meta-acao") return req.method === "POST" ? acaoMeta(req, env, url) : new Response("use POST", { status: 405 });
  if (sub === "campanhas" || sub === "utms" || sub === "relatorios") return telaRelatorio(env, url, base, esc, css, sub);
  if (sub === "" || sub === "resumo") return telaResumo(env, url, base, esc, css);
  if (sub === "criativos") return telaRelatorio(env, url, base, esc, css, "criativos");
  if (sub === "pedidos") {
    const f = lerFiltrosPedidos(url.searchParams);
    const { desde, ate } = intervaloPedidos(f);
    const todos = (await banco(env, "pedidos", { desde, limite: 20000 })).filter((p) => p.criado_em < ate && !ehTeste(p));
    if (url.searchParams.has("json")) return Response.json({ periodo: f.p, total: todos.length, resumo: resumoPedidos(todos), pedidos: todos.slice(0, 1000) }, { headers: { "cache-control": "no-store" } });
    return pagina(htmlPedidosUtmify(montarPedidos(todos, f), f, { esc }), css, "Pedidos", base, "pedidos");
  }
  let novo = null, criado = null;
  if (sub === "webhooks") { // ações da aba Webhooks (criar, ativar/desativar, renomear, apagar)
    const r = await acaoWebhooks(req, env, url, base);
    if (r instanceof Response) return r;
    criado = r.criado;
  } else if (req.method === "POST") {
    const origem = req.headers.get("origin");
    if (origem && new URL(origem).host !== url.host) return new Response("origem inválida", { status: 403 });
    const f = await req.formData();
    if (f.get("acao") === "criar") {
      const nome = String(f.get("nome") || "").trim().slice(0, 60);
      const provedor = PROVEDORES.includes(f.get("provedor")) ? f.get("provedor") : "outro";
      if (nome) novo = (await banco(env, "entrada-criar", { nome, provedor })).token;
    } else if (f.get("acao") === "desativar") {
      await banco(env, "entrada-desativar", { id: String(f.get("id") || "") });
    } else if (f.get("acao") === "compra-ligar" || f.get("acao") === "compra-desligar") {
      await banco(env, "entrada-compra", { id: String(f.get("id") || "").slice(0, 64), ligado: f.get("acao") === "compra-ligar" });
    }
  }
  const aba = criado ? "webhooks" : ABAS[url.searchParams.get("aba")] ? url.searchParams.get("aba") : ABA_PADRAO; // ?aba=vendas antigo cai em Webhooks
  const d = await dadosIntegracoes(env);
  if (aba === "anuncios") d.perfisMeta = await lerPerfis(env).catch(() => []);
  if (aba === "pixel") d.pixelMeta = await lerPixel(env).catch(() => null);
  if (aba === "whatsapp") d.whatsapp = { conexao: await lerConexaoWhatsapp(env), numeros: await lerNumerosWhatsapp(env), configurado: Boolean(centralDoWhatsapp(env, url.origin)),
    msg: url.searchParams.get("wa") || "", erroMsg: (url.searchParams.get("wa_erro") || "").slice(0, 200) };
  d.metaMsg = { msg: url.searchParams.get("meta") || "", erroMsg: (url.searchParams.get("meta_erro") || "").slice(0, 200) };
  return pagina(htmlIntegracoes(d, { aba, base, host: url.host, esc, env, novo, criado }), css, "Integrações", base, "entradas");
}
