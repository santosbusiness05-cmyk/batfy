// Tela Meta Ads no padrão da UTMify (14/12): Contas → Campanhas → Conjuntos → Anúncios.
// Dados: gasto-meta-ads:<dia> (leitor-meta.js, nível de anúncio, com IC/LPV/Pix) + meta:estrutura (status e orçamento atuais)
// + vendas pagas do banco. Venda → objeto: id no começo da utm_term (anúncio ou conjunto) ou no fim de "nome|id";
// sem id, pelo nome (utm_campaign → campanha, utm_medium → conjunto, utm_content → anúncio).
import { nomeCampanhaDaUtm } from "./gasto.js";
import { metricas } from "./telas.js";
import { pedidosBump } from "./compras.js";

export const NIVEIS = { contas: "Contas", campanhas: "Campanhas", conjuntos: "Conjuntos", anuncios: "Anúncios" };
const baixo = (s) => String(s || "").trim().toLowerCase();
const liquido = (p) => p.total_cents - (p.taxa_cents || 0);
const lista = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 200);

export function lerSelecao(q) {
  return { contas: lista(q.get("contas")), campanhas: lista(q.get("campanhas")), conjuntos: lista(q.get("conjuntos")), anuncios: lista(q.get("anuncios")) };
}

// Semáforo (do Metrikfy): margem sobre o faturamento líquido ≥ 20% escalar · 0 a 20% manter · prejuízo pausar.
// Sem venda: gastou mais que o CPA máximo (receita média por venda do período) = pausar; senão aguardando.
export function sinal(x, cpaMax) {
  if (!x.gasto) return null;
  if (!x.vendas) return cpaMax && x.gasto >= cpaMax ? { cor: "verm", txt: "Pausar", dica: "gastou mais que o CPA máximo sem vender" } : { cor: "cinza", txt: "Aguardando", dica: "ainda sem venda, gasto abaixo do CPA máximo" };
  const m = x.fat ? (x.fat - x.gasto) / x.fat : -1;
  if (m >= 0.2) return { cor: "verde", txt: "Escalar", dica: "margem de 20% ou mais" };
  if (m >= 0) return { cor: "amar", txt: "Manter", dica: "lucro, mas margem abaixo de 20%" };
  return { cor: "verm", txt: "Pausar", dica: "gasto maior que o faturamento" };
}

// anunciosDias = [{dia, anuncios:[...]}]; est = meta:estrutura; pedidos = pagos e outros do período.
// id no fim da UTM (padrão UTMify "nome|id") ou no começo da utm_term ("{{ad.id}}.lp-a").
export const idNoFim = (v) => (String(v || "").match(/\|\s*(\d{6,})\s*$/) || [])[1] || null;
export const idNoComeco = (v) => (String(v || "").match(/^(\d{6,})/) || [])[1] || null;
const semId = (v) => baixo(String(v || "").replace(/\|\s*\d{6,}\s*$/, ""));
// "Com restrições" da UTMify
const RESTRITO = new Set(["WITH_ISSUES", "DISAPPROVED", "PENDING_BILLING_INFO", "ACCOUNT_DISABLED"]);

export function montarMeta(anunciosDias, est, pedidos, { nivel = "campanhas", sel = {}, status = "", nome = "", produto = "", movimento = false } = {}) {
  est = est || { contas: [], campanhas: [], conjuntos: [], anuncios: [] };
  const zero = (o) => ({ ...o, gasto: 0, cliques: 0, impressoes: 0, ic: 0, lpv: 0, pix: 0, vendas: 0, fat: 0, bruto: 0 });
  const camp = new Map(), conj = new Map(), ad = new Map();
  for (const c of est.campanhas || []) camp.set(c.id, zero({ id: c.id, nome: c.nome, conta: c.conta, status: c.status, efetivo: c.efetivo, orcamento: c.orcamento }));
  for (const c of est.conjuntos || []) conj.set(c.id, zero({ id: c.id, nome: c.nome, conta: c.conta, campanha_id: c.campanha_id, status: c.status, efetivo: c.efetivo, orcamento: c.orcamento }));
  for (const a of est.anuncios || []) ad.set(a.id, zero({ id: a.id, nome: a.nome, conta: a.conta, campanha_id: a.campanha_id, conjunto_id: a.conjunto_id, status: a.status, efetivo: a.efetivo, img: a.img || "" }));
  const somar = (x, l) => { x.gasto += Math.round((Number(l.gasto) || 0) * 100); for (const k of ["cliques", "impressoes", "ic", "lpv", "pix"]) x[k] += Number(l[k]) || 0; };
  for (const d of anunciosDias) for (const l of d.anuncios || []) {
    // anúncio apagado da conta continua aparecendo pelo gasto que teve
    if (!camp.has(l.campanha_id)) camp.set(l.campanha_id, zero({ id: l.campanha_id, nome: l.campanha, conta: l.conta, status: "DELETED", efetivo: "DELETED", orcamento: null }));
    if (!conj.has(l.conjunto_id)) conj.set(l.conjunto_id, zero({ id: l.conjunto_id, nome: l.conjunto, conta: l.conta, campanha_id: l.campanha_id, status: "DELETED", efetivo: "DELETED", orcamento: null }));
    if (!ad.has(l.anuncio_id)) ad.set(l.anuncio_id, zero({ id: l.anuncio_id, nome: l.anuncio, conta: l.conta, campanha_id: l.campanha_id, conjunto_id: l.conjunto_id, status: "DELETED", efetivo: "DELETED" }));
    somar(camp.get(l.campanha_id), l); somar(conj.get(l.conjunto_id), l); somar(ad.get(l.anuncio_id), l);
  }
  // índices por nome para casar vendas
  const campPorNome = new Map(); for (const c of camp.values()) if (!campPorNome.has(baixo(c.nome))) campPorNome.set(baixo(c.nome), c);
  // Venda → anúncio: id do anúncio (utm_term ou utm_content "nome|id"); senão conjunto (utm_medium "nome|id"),
  // campanha (utm_campaign "nome|id" ou nome) e, dentro dela, conjunto/anúncio pelo nome.
  const produtos = new Set();
  let semCampanha = 0, semUtm = 0;
  // order bump = mesma venda (igual à UTMify); conta sobre o que passa no filtro de produto
  const bump = pedidosBump(pedidos.filter((p) => p.status === "pago" && (!produto || (p.produtos || []).some((it) => it.nome === produto))));
  for (const p of pedidos) {
    if (p.status !== "pago") continue;
    for (const it of p.produtos || []) if (it.nome) produtos.add(it.nome);
    if (produto && !(p.produtos || []).some((it) => it.nome === produto)) continue;
    const a = p.atribuicao || {};
    let x = ad.get(idNoComeco(a.utm_term)) || ad.get(idNoFim(a.utm_content)) || ad.get(idNoComeco(a.utm_content)) || null;
    // no template de UTM do Batfy a utm_term leva o id do CONJUNTO ("{{adset.id}}.lp-a"); no da UTMify, o do anúncio
    let s = x ? conj.get(x.conjunto_id) : conj.get(idNoComeco(a.utm_term)) || conj.get(idNoFim(a.utm_medium)) || null;
    let c = x ? camp.get(x.campanha_id) : s ? camp.get(s.campanha_id) : camp.get(idNoFim(a.utm_campaign)) || campPorNome.get(nomeCampanhaDaUtm(a.utm_campaign)) || campPorNome.get(semId(a.utm_campaign));
    if (!x && c) x = [...ad.values()].find((y) => y.campanha_id === c.id && (!s || y.conjunto_id === s.id) && baixo(y.nome) === semId(String(a.utm_content || "").split("|")[0]));
    if (!s && c) s = x ? conj.get(x.conjunto_id) : [...conj.values()].find((y) => y.campanha_id === c.id && baixo(y.nome) === semId(String(a.utm_medium || "").split("|")[0]));
    if (!c) { if (a.utm_campaign) semCampanha++; else semUtm++; continue; }
    const v = liquido(p);
    for (const alvo of [c, s, x]) if (alvo) { alvo.vendas += bump.has(p) ? 0 : 1; alvo.fat += v; alvo.bruto += p.total_cents; }
  }
  // ROAS como no Resumo e na UTMify: faturamento BRUTO ÷ gasto (Faturamento/Lucro/ROI da tabela seguem no líquido)
  const comMetricas = (x) => { const m = metricas(x); return { ...x, ...m, roas: x.gasto ? x.bruto / x.gasto : null, cpi: x.ic ? Math.round(x.gasto / x.ic) : null }; };
  // contas
  const contas = new Map();
  for (const c of camp.values()) {
    const k = c.conta || "(sem conta)";
    const t = contas.get(k) || zero({ id: k, nome: k, campanhas: 0, ativas: 0 });
    for (const f of ["gasto", "cliques", "impressoes", "ic", "lpv", "pix", "vendas", "fat", "bruto"]) t[f] += c[f];
    t.campanhas++; if (c.efetivo === "ACTIVE") t.ativas++;
    contas.set(k, t);
  }
  for (const e of est.contas || []) if (!contas.has(e.nome)) contas.set(e.nome, zero({ id: e.nome, nome: e.nome, campanhas: 0, ativas: 0 }));
  // filtros da seleção (cada nível filtra os de baixo, como na UTMify)
  const tem = (arr, v) => !arr || !arr.length || arr.includes(v);
  const campsSel = [...camp.values()].filter((c) => tem(sel.contas, c.conta));
  const idsCamp = new Set(campsSel.filter((c) => tem(sel.campanhas, c.id)).map((c) => c.id));
  const conjsSel = [...conj.values()].filter((c) => idsCamp.has(c.campanha_id));
  const idsConj = new Set(conjsSel.filter((c) => tem(sel.conjuntos, c.id)).map((c) => c.id));
  const adsSel = [...ad.values()].filter((a) => idsCamp.has(a.campanha_id) && idsConj.has(a.conjunto_id));
  let linhas = { contas: [...contas.values()], campanhas: campsSel, conjuntos: conjsSel, anuncios: adsSel }[nivel] || campsSel;
  const st = { ativos: (x) => x.efetivo === "ACTIVE" || (nivel === "contas" && x.ativas > 0), pausados: (x) => x.efetivo !== "ACTIVE" && x.efetivo !== "DELETED" && !RESTRITO.has(x.efetivo) && nivel !== "contas", restricoes: (x) => RESTRITO.has(x.efetivo), "com-gasto": (x) => x.gasto > 0 }[status];
  if (st) linhas = linhas.filter(st);
  // igual à UTMify: fora do "Máximo", só aparece o que gastou ou vendeu no período (contas sempre aparecem)
  if (movimento && nivel !== "contas" && status !== "pausados") linhas = linhas.filter((x) => x.gasto > 0 || x.vendas > 0);
  if (nome) linhas = linhas.filter((x) => baixo(x.nome).includes(baixo(nome)));
  linhas = linhas.map(comMetricas).sort((a, b) => b.gasto - a.gasto || b.fat - a.fat || (b.efetivo === "ACTIVE") - (a.efetivo === "ACTIVE") || String(a.nome).localeCompare(String(b.nome)));
  const total = comMetricas(linhas.reduce((t, x) => { for (const f of ["gasto", "cliques", "impressoes", "ic", "lpv", "pix", "vendas", "fat", "bruto"]) t[f] += x[f]; return t; }, zero({})));
  // CPA máximo para o semáforo = receita líquida média por venda de todas as campanhas no período
  const todas = [...camp.values()];
  const v = todas.reduce((s, c) => s + c.vendas, 0), f = todas.reduce((s, c) => s + c.fat, 0);
  const cpaMax = v ? Math.round(f / v) : null;
  for (const x of linhas) x.sinal = nivel === "contas" ? null : sinal(x, cpaMax);
  const contagem = { contas: contas.size, campanhas: campsSel.length, conjuntos: conjsSel.length, anuncios: adsSel.length };
  const idConta = Object.fromEntries((est.contas || []).map((e) => [e.nome, e.id]));
  return { linhas, total, nivel, cpaMax, semCampanha, semUtm, naoTrack: semCampanha + semUtm, contagem, contasLista: [...contas.keys()].sort(), produtosLista: [...produtos].sort(), idConta,
    nomes: { campanhas: Object.fromEntries([...camp.values()].map((c) => [c.id, c.nome])), conjuntos: Object.fromEntries([...conj.values()].map((c) => [c.id, c.nome])) } };
}

// ---------- HTML ----------
const reais = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const pct = (v) => (v === null || !Number.isFinite(v) ? "N/A" : `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const razao = (v) => (v === null || !Number.isFinite(v) ? "N/A" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const din = (v) => (v === null || v === undefined ? "N/A" : reais(v));
const STATUS_TXT = { ACTIVE: "Ativo", PAUSED: "Pausado", CAMPAIGN_PAUSED: "Campanha pausada", ADSET_PAUSED: "Conjunto pausado", DELETED: "Excluído", ARCHIVED: "Arquivado",
  IN_PROCESS: "Em processamento", WITH_ISSUES: "Com problemas", DISAPPROVED: "Reprovado", PENDING_REVIEW: "Em análise", PREAPPROVED: "Pré-aprovado", PENDING_BILLING_INFO: "Falta pagamento", OUTRO: "—" };

// [id, título, valor(x) → html, ordenar(x) → número, dica, ligada por padrão]
export const COLUNAS_META = [
  ["vendas", "Vendas", (x) => num(x.vendas), (x) => x.vendas, "Vendas aprovadas com a UTM deste item", true],
  ["cpa", "CPA", (x) => din(x.cpa), (x) => x.cpa ?? 1e15, "Gasto ÷ vendas", true],
  ["gasto", "Gastos", (x) => reais(x.gasto), (x) => x.gasto, "Valor gasto na Meta no período", true],
  ["fat", "Faturamento", (x) => reais(x.fat), (x) => x.fat, "Líquido das vendas (total − taxa da plataforma)", true],
  ["lucro", "Lucro", (x) => `<span class="${x.lucro > 0 ? "pos" : x.lucro < 0 ? "neg" : ""}">${reais(x.lucro)}</span>`, (x) => x.lucro, "Faturamento − gasto", true],
  ["roas", "ROAS", (x) => razao(x.roas), (x) => x.roas ?? -1, "Faturamento bruto ÷ gasto (igual ao Resumo e à UTMify)", true],
  ["margem", "Margem", (x) => `<span class="${x.margem < 0 ? "neg" : ""}">${pct(x.margem)}</span>`, (x) => x.margem ?? -9, "Lucro ÷ faturamento", true],
  ["roi", "ROI", (x) => `<span class="${x.roi !== null && x.roi < 1 ? "neg" : ""}">${razao(x.roi)}</span>`, (x) => x.roi ?? -9, "Faturamento ÷ gastos totais (igual à UTMify); abaixo de 1 = prejuízo", true],
  ["ic", "IC", (x) => num(x.ic), (x) => x.ic, "Inicializações de checkout (pixel da Meta)", true],
  ["cpi", "CPI", (x) => din(x.cpi), (x) => x.cpi ?? 1e15, "Custo por inicialização de checkout", true],
  ["cpc", "CPC", (x) => din(x.cpc), (x) => x.cpc ?? 1e15, "Gasto ÷ cliques no link", true],
  ["ctr", "CTR", (x) => pct(x.ctr), (x) => x.ctr ?? -1, "Cliques no link ÷ impressões", true],
  ["cpm", "CPM", (x) => din(x.cpm), (x) => x.cpm ?? 1e15, "Custo por mil impressões", true],
  ["impressoes", "Impressões", (x) => num(x.impressoes), (x) => x.impressoes, "", true],
  ["cliques", "Cliques", (x) => num(x.cliques), (x) => x.cliques, "Cliques no link", true],
  ["sinal", "Sinal", (x) => (x.sinal ? `<span class="msin ${x.sinal.cor}" title="${x.sinal.dica}">${x.sinal.txt}</span>` : "—"), (x) => ({ verde: 3, amar: 2, cinza: 1, verm: 0 }[x.sinal && x.sinal.cor] ?? -1), "Escalar ≥ 20% de margem · Manter 0–20% · Pausar no prejuízo ou gasto acima do CPA máximo sem venda", true],
  ["lpv", "Vis. da página", (x) => num(x.lpv), (x) => x.lpv, "Visualizações da página de destino", false],
  ["pix", "Pix gerados", (x) => num(x.pix), (x) => x.pix, "Informações de pagamento adicionadas (pixel)", false],
];

export function htmlMeta(d, { base, esc, filtros, periodos, recebido, acoes = [], temToken = false }) {
  const json = (x) => JSON.stringify(x).replace(/</g, "\\u003c");
  const sel = filtros.sel;
  const q = (extra) => { const u = new URLSearchParams({ p: filtros.p }); for (const k of ["de", "ate", "conta", "produto", "status"]) if (filtros[k]) u.set(k, filtros[k]); for (const k of ["contas", "campanhas", "conjuntos", "anuncios"]) if (sel[k].length) u.set(k, sel[k].join(",")); for (const [k, v] of Object.entries(extra)) if (v) u.set(k, v); else u.delete(k); return esc(`${base}/campanhas?${u}`); };
  // Abas como na UTMify: filha renomeada pela seleção de cima ("CJs de 2 campanhas") e contador "N itens ×" que limpa o nível.
  const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;
  const tituloAba = (k) => {
    if (k === "conjuntos" && sel.campanhas.length) return `CJs de ${plural(sel.campanhas.length, "campanha", "campanhas")}`;
    if (k === "anuncios" && sel.conjuntos.length) return `ADs de ${plural(sel.conjuntos.length, "conjunto", "conjuntos")}`;
    if (k === "anuncios" && sel.campanhas.length) return `ADs de ${plural(sel.campanhas.length, "campanha", "campanhas")}`;
    if (k === "campanhas" && sel.contas.length) return `Campanhas de ${plural(sel.contas.length, "conta", "contas")}`;
    return NIVEIS[k];
  };
  const SVG = (d) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICO_ABA = { contas: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>', campanhas: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>', conjuntos: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>', anuncios: '<rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>' };
  const chipAba = (k) => k === d.nivel ? `<span class="nsel nsel-vivo" hidden><b>0 itens</b><button type="button" class="nsel-x" title="Limpar a seleção">×</button></span>` : sel[k] && sel[k].length ? `<span class="nsel">${plural(sel[k].length, "item", "itens")}<a href="${q({ nivel: d.nivel, [k]: "" })}" title="Limpar a seleção de ${NIVEIS[k].toLowerCase()}">×</a></span>` : "";
  const abas = `<nav class="mabas">${Object.keys(NIVEIS).map((k) => `<div class="mab2${d.nivel === k ? " on" : ""}"><a class="mab2-a" data-nivel="${k}" href="${q({ nivel: k })}">${SVG(ICO_ABA[k])}<span>${esc(tituloAba(k))}</span></a>${chipAba(k)}</div>`).join("")}</nav>`;
  const op = (nome, rotulo, opcoes, atual) => `<label class="uf"><span>${rotulo}</span><select name="${nome}" onchange="this.form.submit()">${Object.entries(opcoes).map(([v, t]) => `<option value="${esc(v)}"${v === atual ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  const ocultos = ["contas", "campanhas", "conjuntos", "anuncios"].filter((k) => sel[k].length).map((k) => `<input type="hidden" name="${k}" value="${esc(sel[k].join(","))}">`).join("");
  const doNivel = { contas: "da Conta", campanhas: "da Campanha", conjuntos: "do Conjunto", anuncios: "do Anúncio" }[d.nivel];
  const form = `<form class="mform" method="get"><input type="hidden" name="nivel" value="${esc(d.nivel)}">${ocultos}
<label class="uf"><span>Nome ${doNivel}</span><input name="nome" value="${filtros.nome ? esc(filtros.nome) : ""}" placeholder="Filtrar por nome"></label>
${op("status", `Status ${doNivel}`, d.nivel === "contas" ? { "": "Qualquer", ativos: "Com campanha ativa", "com-gasto": "Com gasto no período" } : { "": "Qualquer", ativos: "Ativo", pausados: "Pausado", restricoes: "Com restrições", "com-gasto": "Com gasto no período" }, filtros.status)}
${op("p", "Período de Visualização", periodos, filtros.p)}${filtros.p === "personalizado" ? `<label class="uf"><span>De</span><input type="date" name="de" value="${esc(filtros.de || "")}" onchange="this.form.submit()"></label><label class="uf"><span>Até</span><input type="date" name="ate" value="${esc(filtros.ate || "")}" onchange="this.form.submit()"></label>` : ""}
${op("conta", "Conta de Anúncio", { "": "Qualquer", ...Object.fromEntries(d.contasLista.map((c) => [c, c])) }, filtros.conta)}
${op("produto", "Produto", { "": "Qualquer", ...Object.fromEntries((d.produtosLista || []).map((c) => [c, c])) }, filtros.produto || "")}</form>`;
  const selDe = { campanhas: "contas", conjuntos: "campanhas", anuncios: "conjuntos" }[d.nivel];
  const filtrando = ["contas", "campanhas", "conjuntos"].filter((k) => sel[k].length && k !== d.nivel);
  const editavel = d.nivel !== "contas";
  const linhaNome = (x) => {
    const sub = d.nivel === "contas" ? `${num(x.campanhas)} campanha(s) · ${num(x.ativas)} ativa(s)` : d.nivel === "campanhas" ? esc(x.conta) : d.nivel === "conjuntos" ? esc(d.nomes.campanhas[x.campanha_id] || "") : `${esc(d.nomes.conjuntos[x.conjunto_id] || "")}`;
    if (d.nivel !== "anuncios") return `<span title="${sub}">${esc(x.nome)}</span>`;
    // Criativo: miniatura (clique abre grande) + etiqueta verde com as vendas do período
    const img = x.img ? `<a class="mthumb" href="${esc(x.img)}" target="_blank" rel="noopener noreferrer" title="Ver o criativo"><img src="${esc(x.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>` : `<span class="mthumb vazio" title="Sem prévia (a Meta não mandou a imagem)">▶</span>`;
    const quando = filtros.p === "hoje" ? " hoje" : filtros.p === "ontem" ? " ontem" : "";
    const vend = x.vendas ? `<em class="mvend">✓ ${num(x.vendas)} ${x.vendas === 1 ? "venda" : "vendas"}${quando}</em>` : "";
    return `<span class="mad">${img}<span class="mad-t"><span title="${sub}">${esc(x.nome)}</span>${vend}</span></span>`;
  };
  const statusHtml = (x) => {
    if (!editavel) return "";
    const pode = x.efetivo !== "DELETED" && x.status !== "ARCHIVED" && x.status !== "DELETED";
    const lig = x.status === "ACTIVE";
    const aviso = lig && x.efetivo !== "ACTIVE" ? `<small class="ef">${esc(STATUS_TXT[x.efetivo] || x.efetivo)}</small>` : !pode ? `<small class="ef">${esc(STATUS_TXT[x.efetivo] || "")}</small>` : "";
    return `<td class="cst"><label class="sw${pode ? "" : " off"}" title="${lig ? "Ligado — clique para pausar" : "Pausado — clique para ligar"}"><input type="checkbox" data-acao="status" data-id="${esc(x.id)}" data-nome="${esc(x.nome)}"${lig ? " checked" : ""}${pode ? "" : " disabled"}><i></i></label>${aviso}</td>`;
  };
  const orcHtml = (x) => {
    if (d.nivel === "contas" || d.nivel === "anuncios") return "";
    if (!x.orcamento) return `<td class="corc"><span class="mut" title="${d.nivel === "campanhas" ? "Orçamento nos conjuntos (ABO)" : "Orçamento na campanha (CBO)"}">N/A</span></td>`;
    return `<td class="corc"><button type="button" class="orc" data-acao="orcamento" data-id="${esc(x.id)}" data-nome="${esc(x.nome)}" data-cents="${x.orcamento.cents}" data-tipo="${x.orcamento.tipo}">${reais(x.orcamento.cents)}<small>${x.orcamento.tipo === "diario" ? "Diário" : "Vitalício"}</small></button></td>`;
  };
  const thSt = editavel ? `<th class="cst">Status</th>` : "", thOrc = d.nivel === "campanhas" || d.nivel === "conjuntos" ? `<th class="corc">Orçamento</th>` : "";
  const ths = COLUNAS_META.map(([id, t, , , dica]) => `<th data-col="${id}" data-ord="${id}"${dica ? ` title="${esc(dica)}"` : ""}>${t}</th>`).join("");
  const trs = d.linhas.map((x, i) => `<tr data-i="${i}" data-id="${esc(x.id)}" data-conta="${esc((d.idConta || {})[x.conta] || "")}"><td class="cck"><input type="checkbox" class="ck" value="${esc(x.id)}"${sel[d.nivel] && sel[d.nivel].includes(x.id) ? " checked" : ""}></td>${statusHtml(x)}<td class="esq cnome">${linhaNome(x)}</td>${orcHtml(x)}${COLUNAS_META.map(([id, , f]) => `<td data-col="${id}">${f(x)}</td>`).join("")}</tr>`).join("");
  const vazio = `<tr><td colspan="40" class="vazio">${d.contagem.campanhas ? "Nada com esses filtros." : "A lista da Meta ainda não chegou. O Batfy lê de hora em hora (Integrações → Anúncios → Ler agora)."}</td></tr>`;
  const somaOrc = d.linhas.reduce((t, x) => t + (x.orcamento && x.orcamento.tipo === "diario" ? x.orcamento.cents : 0), 0);
  const tot = `<tfoot><tr><td class="cck">N/A</td>${editavel ? '<td class="cst">N/A</td>' : ""}<td class="esq cnome"><b>${esc(plural(d.linhas.length, NIVEIS[d.nivel].toUpperCase().replace(/S$/, ""), NIVEIS[d.nivel].toUpperCase()))}</b></td>${d.nivel === "campanhas" || d.nivel === "conjuntos" ? `<td class="corc">${somaOrc ? reais(somaOrc) : "N/A"}</td>` : ""}${COLUNAS_META.map(([id, , f]) => `<td data-col="${id}"><b>${id === "sinal" ? "" : f(d.total)}</b></td>`).join("")}</tr></tfoot>`;
  const ordens = Object.fromEntries(COLUNAS_META.map(([id, , , o]) => [id, d.linhas.map(o)]));
  const colsMenu = `<details class="mcols"><summary class="mico" title="Personalizar colunas">${SVG('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>')}</summary><div class="mcols-l">${COLUNAS_META.map(([id, t, , , , on]) => `<label><input type="checkbox" data-colsel="${id}"${on ? " checked" : ""}> ${t}</label>`).join("")}<button type="button" class="sec mcols-r">Restaurar padrão</button></div></details>`;
  const semSel = `title="Primeiro selecione ${{ contas: "uma conta", campanhas: "uma campanha", conjuntos: "um conjunto", anuncios: "um anúncio" }[d.nivel]} para essa ação."`;
  const acoesMenu = `<details class="macoes"><summary class="mico" title="Ações com os selecionados">${SVG('<polyline points="6 9 12 15 18 9"/>')}</summary><div class="macoes-l">
${editavel ? `<button type="button" data-massa="ACTIVE" ${semSel}>Ativar</button><button type="button" data-massa="PAUSED" ${semSel}>Desativar</button>` : ""}
<button type="button" data-massa="filtrar" ${semSel}>Filtrar selecionadas</button><button type="button" data-massa="copiar" ${semSel}>Copiar ID(s)</button>
${editavel ? `<button type="button" data-massa="gerenciador" ${semSel}>Abrir no gerenciador ↗</button>` : ""}</div></details>`;
  const pag = `<div class="mpag"><span class="mut mpag-i"></span><label>Por página <select class="mpag-n"><option>25</option><option>50</option><option>100</option><option value="9999" selected>Todas</option></select></label><span><button type="button" class="sec mpag-a">‹ Anterior</button><button type="button" class="sec mpag-p">Próxima ›</button></span></div>`;
  const hist = acoes.length ? `<details class="card mhist"><summary>Alterações feitas pelo Batfy (${num(acoes.length)})</summary><table><thead><tr><th class="esq">Quando</th><th class="esq">Item</th><th class="esq">Mudança</th></tr></thead><tbody>${acoes.slice(0, 50).map((a) => `<tr><td class="esq">${new Date(a.quando - 3 * 3600000).toISOString().slice(0, 16).replace("T", " ").split(" ").map((s, i) => (i ? s : `${s.slice(8)}/${s.slice(5, 7)}`)).join(" ")}</td><td class="esq">${esc(a.nome)} <small class="mut">${esc(NIVEIS[a.nivel] || "")}</small></td><td class="esq">${a.tipo === "status" ? `${a.antes === "ACTIVE" ? "Ligado" : "Pausado"} → <b>${a.depois === "ACTIVE" ? "Ligado" : "Pausado"}</b>` : `${reais(a.antes)} → <b>${reais(a.depois)}</b>`}</td></tr>`).join("")}</tbody></table></details>` : "";
  const hora = recebido ? new Date(recebido - 3 * 3600000).toISOString().slice(11, 16) : "";
  const aviso = "";
  const nt = d.naoTrack || 0;
  const selo = `<button type="button" class="mtrack ${nt ? "laranja" : "verde"}" data-abre="mdlg-track">${nt ? `⚠ ${plural(nt, "venda não trackeada", "vendas não trackeadas")}` : "✓ Todas as vendas trackeadas"}</button>`;
  const dlgTrack = `<dialog class="mdlg" id="mdlg-track"><h3>${nt ? `Você tem ${plural(nt, "venda não trackeada", "vendas não trackeadas")}` : "Todas as vendas foram ligadas a uma campanha"}</h3>
<p class="mut">Venda aprovada no período que entra no Resumo, mas não tem campanha da Meta identificável.</p>
<ul class="mdlg-l"><li><b>${num(d.semCampanha || 0)}</b> com utm_campaign que não bate com nenhuma campanha da Meta <small>código de UTMs errado no anúncio, campanha de outra conta ou nome mudado</small></li>
<li><b>${num(d.semUtm || 0)}</b> sem UTM nenhuma <small>orgânico, link direto, e-mail/WhatsApp ou página sem o script de rastreio</small></li></ul>
<div class="mm-b"><a class="btn sec" href="${base}/utms?p=${esc(filtros.p)}">Investigar em UTMs</a><button type="button" class="sec" data-fecha>Fechar</button></div></dialog>`;
  const semToken = temToken ? "" : `<div class="alerta">Ligar/pausar e orçamento estão desligados: falta o token da Meta no painel.</div>`;
  return `<div class="pagina mpagina">
${abas}<div class="mcard">
<div class="mbarra"><div class="mbarra-e">${colsMenu}<button type="button" class="mico mrecolhe" title="Recolher filtros">${SVG('<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>')}</button>${acoesMenu}<a class="mgest btn sec" hidden href="#" target="_blank" rel="noopener">Abrir no gerenciador</a>${selo}</div>
<div class="mbarra-d"><span class="mut">${hora ? `Atualizado às ${hora}` : "Aguardando a 1ª leitura da Meta"}${d.cpaMax ? ` · CPA máx. ${reais(d.cpaMax)}` : ""}</span><a class="btn mprim" href="">Atualizar</a></div></div>
<div class="mfiltros">${form}</div>${semToken}
<div class="tw tela-t mtab${editavel ? "" : " sem-st"}"><table><thead><tr><th class="cck"><input type="checkbox" class="ck-todos" title="Selecionar todos"></th>${thSt}<th class="esq cnome" data-ord="nome">${{ contas: "Conta", campanhas: "Campanha", conjuntos: "Conjunto", anuncios: "Anúncio" }[d.nivel]}</th>${thOrc}${ths}</tr></thead><tbody>${trs || vazio}</tbody>${d.linhas.length ? tot : ""}</table></div></div>
${pag}${hist}
<p class="mut nota-t">Venda → anúncio pelo id na utm_term (anúncio ou conjunto) ou no fim de "nome|id"; sem id, pelo nome em utm_campaign/utm_medium/utm_content. Faturamento = líquido. Selecione linhas e clique na próxima aba para ver só o que está dentro delas.</p>
<div class="mmodal" hidden><div class="mmodal-c"><h3 class="mm-t"></h3><p class="mm-p mut"></p><label class="mm-in" hidden><span>Novo orçamento (R$)</span><input type="text" inputmode="decimal" class="mm-v"></label><div class="mm-b"><button type="button" class="sec mm-n">Cancelar</button><button type="button" class="mm-s">Confirmar</button></div></div></div>
<div class="mtoast" hidden></div>${dlgTrack}
<script type="module">
const NIVEL = ${json(d.nivel)}, ORD = ${json(ordens)}, URL_ACAO = ${json(`${base}/meta-acao`)}, NOMES = ${json(d.linhas.map((x) => String(x.nome).toLowerCase()))};
const proximo = { contas: "campanhas", campanhas: "conjuntos", conjuntos: "anuncios" }[NIVEL];
const tb = document.querySelector(".mtab tbody"), linhas = [...tb.querySelectorAll("tr[data-i]")];
const $ = (s) => document.querySelector(s);
// ---- colunas (guardadas no navegador)
const CH = "batfyColsMeta", padrao = [...document.querySelectorAll("[data-colsel]")].filter((c) => c.checked).map((c) => c.dataset.colsel);
let cols = (() => { try { return JSON.parse(localStorage.getItem(CH)) || padrao; } catch { return padrao; } })();
function aplicarCols() { document.querySelectorAll("[data-colsel]").forEach((c) => { c.checked = cols.includes(c.dataset.colsel); }); document.querySelectorAll(".mtab [data-col]").forEach((el) => { el.hidden = !cols.includes(el.dataset.col); }); }
document.querySelectorAll("[data-colsel]").forEach((c) => c.addEventListener("change", () => { cols = [...document.querySelectorAll("[data-colsel]")].filter((x) => x.checked).map((x) => x.dataset.colsel); localStorage.setItem(CH, JSON.stringify(cols)); aplicarCols(); }));
$(".mcols-r").onclick = () => { cols = padrao; localStorage.removeItem(CH); aplicarCols(); };
aplicarCols();
// ---- ordenação
let ordem = null, desc = true;
document.querySelectorAll(".mtab th[data-ord]").forEach((th) => th.addEventListener("click", () => {
  const k = th.dataset.ord; desc = ordem === k ? !desc : k !== "nome"; ordem = k;
  document.querySelectorAll(".mtab th").forEach((t) => t.classList.remove("asc", "desc")); th.classList.add(desc ? "desc" : "asc");
  const val = (tr) => (k === "nome" ? NOMES[tr.dataset.i] : ORD[k][tr.dataset.i]);
  linhas.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
  linhas.forEach((tr) => tb.appendChild(tr)); pagina = 0; paginar();
}));
// ---- paginação
let pagina = 0;
function paginar() {
  const vis = linhas.filter((tr) => !tr.classList.contains("fora")), n = Number($(".mpag-n").value), tot = vis.length, ini = pagina * n;
  linhas.forEach((tr) => { tr.hidden = true; }); vis.forEach((tr, i) => { tr.hidden = i < ini || i >= ini + n; });
  $(".mpag-i").textContent = tot ? (ini + 1) + "–" + Math.min(tot, ini + n) + " de " + tot : "";
  $(".mpag").hidden = tot <= n && pagina === 0; $(".mpag-a").disabled = pagina === 0; $(".mpag-p").disabled = ini + n >= tot;
}
$(".mpag-n").onchange = () => { pagina = 0; paginar(); }; $(".mpag-a").onclick = () => { pagina--; paginar(); }; $(".mpag-p").onclick = () => { pagina++; paginar(); };
paginar();
// ---- seleção → filtra a próxima aba
function linkGerenciador(ids) {
  const tr = tb.querySelector('tr[data-id="' + CSS.escape(ids[0]) + '"]'), conta = tr ? tr.dataset.conta : "";
  const n = { campanhas: ["campaigns", "campaign"], conjuntos: ["adsets", "adset"], anuncios: ["ads", "ad"] }[NIVEL] || ["campaigns", "campaign"];
  return "https://adsmanager.facebook.com/adsmanager/manage/" + n[0] + "?act=" + encodeURIComponent(conta) + "&selected_" + n[1] + "_ids=" + encodeURIComponent(ids.join(","));
}
const marcados = () => [...tb.querySelectorAll(".ck:checked")].map((c) => c.value);
function atualizarSel() {
  const ids = marcados(), chip = $(".nsel-vivo");
  if (chip) { chip.hidden = !ids.length; chip.querySelector("b").textContent = ids.length + (ids.length === 1 ? " item" : " itens"); }
  const g = $(".mgest"); if (g) { g.hidden = !ids.length || NIVEL === "contas"; if (ids.length) g.href = linkGerenciador(ids); }
  document.querySelectorAll(".mabas a[data-nivel]").forEach((a) => { const u = new URL(a.href); if (ids.length) u.searchParams.set(NIVEL, ids.join(",")); else u.searchParams.delete(NIVEL); a.href = u.pathname + u.search; });
  $(".ck-todos").checked = ids.length && ids.length === linhas.length;
}
tb.addEventListener("change", (e) => { if (e.target.classList.contains("ck")) atualizarSel(); });
$(".ck-todos").onchange = (e) => { tb.querySelectorAll(".ck").forEach((c) => { c.checked = e.target.checked; }); atualizarSel(); };
if ($(".nsel-x")) $(".nsel-x").onclick = (e) => { e.preventDefault(); tb.querySelectorAll(".ck").forEach((c) => { c.checked = false; }); atualizarSel(); };
$(".mrecolhe").onclick = () => { const f = $(".mfiltros"); f.hidden = !f.hidden; $(".mrecolhe").classList.toggle("vira", f.hidden); };
atualizarSel();
// ---- clicar na linha seleciona (igual UTMify), menos em interruptor, orçamento e links
tb.addEventListener("click", (e) => {
  if (e.target.closest("input,button,label,a,select")) return;
  const tr = e.target.closest("tr[data-i]"); if (!tr) return;
  const ck = tr.querySelector(".ck"); ck.checked = !ck.checked; atualizarSel();
});
// ---- diálogos simples
document.querySelectorAll("[data-abre]").forEach((b) => b.addEventListener("click", () => document.getElementById(b.dataset.abre).showModal()));
document.querySelectorAll("dialog [data-fecha]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
// ---- ações em massa
let soSelecionadas = false;
function precisaSel() { const ids = marcados(); if (!ids.length) toast("Primeiro selecione um item para essa ação.", true); return ids; }
document.querySelectorAll("[data-massa]").forEach((b) => b.addEventListener("click", async () => {
  const tipo = b.dataset.massa; b.closest("details").open = false;
  if (tipo === "filtrar") {
    soSelecionadas = !soSelecionadas || !marcados().length ? !!precisaSel().length : false;
    linhas.forEach((tr) => tr.classList.toggle("fora", soSelecionadas && !tr.querySelector(".ck").checked));
    b.textContent = soSelecionadas ? "Mostrar todas" : "Filtrar selecionadas"; pagina = 0; paginar(); return;
  }
  const ids = precisaSel(); if (!ids.length) return;
  if (tipo === "copiar") { await navigator.clipboard.writeText(ids.join(",")).catch(() => {}); toast(ids.length + " ID(s) copiado(s)"); return; }
  if (tipo === "gerenciador") { window.open(linkGerenciador(ids), "_blank", "noopener"); return; }

  pendente = { tipo: "massa", ids, valor: tipo };
  abrir(tipo === "ACTIVE" ? "Ativar " + ids.length + " na Meta?" : "Desativar " + ids.length + " na Meta?", tipo === "ACTIVE" ? "Os itens selecionados voltam a rodar e gastar." : "Os itens selecionados param de rodar agora.", false);
}));
// ---- ações na Meta (status e orçamento), sempre com confirmação
const modal = $(".mmodal"); let pendente = null;
const toast = (t, erro) => { const el = $(".mtoast"); el.textContent = t; el.className = "mtoast" + (erro ? " erro" : ""); el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 4200); };
const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
function abrir(titulo, texto, comValor, valor) { $(".mm-t").textContent = titulo; $(".mm-p").textContent = texto; $(".mm-in").hidden = !comValor; if (comValor) { $(".mm-v").value = valor; setTimeout(() => $(".mm-v").select(), 30); } modal.hidden = false; }
function fechar() { modal.hidden = true; if (pendente && pendente.desfazer) pendente.desfazer(); pendente = null; }
$(".mm-n").onclick = fechar; modal.addEventListener("click", (e) => { if (e.target === modal) fechar(); });
document.addEventListener("keydown", (e) => { if (!modal.hidden && e.key === "Escape") fechar(); if (!modal.hidden && e.key === "Enter") $(".mm-s").click(); });
tb.addEventListener("change", (e) => {
  const el = e.target; if (el.dataset.acao !== "status") return;
  const liga = el.checked; el.checked = !liga; // só muda depois da Meta confirmar
  pendente = { tipo: "status", id: el.dataset.id, valor: liga ? "ACTIVE" : "PAUSED", el };
  abrir(liga ? "Ligar na Meta?" : "Pausar na Meta?", el.dataset.nome + (liga ? " vai voltar a rodar e gastar." : " vai parar de rodar agora."), false);
});
tb.addEventListener("click", (e) => {
  const b = e.target.closest("button.orc"); if (!b) return;
  pendente = { tipo: "orcamento", id: b.dataset.id, el: b, tipoOrc: b.dataset.tipo };
  abrir("Mudar orçamento " + (b.dataset.tipo === "diario" ? "diário" : "total"), b.dataset.nome + " · hoje: " + reais(Number(b.dataset.cents)), true, (Number(b.dataset.cents) / 100).toFixed(2).replace(".", ","));
});
$(".mm-s").onclick = async () => {
  if (!pendente) return;
  const p = pendente; let valor = p.valor;
  if (p.tipo === "orcamento") { const n = Number($(".mm-v").value.replace(/r\$|\s/gi, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); if (!Number.isFinite(n) || n < 5) { toast("Valor inválido (mínimo R$ 5,00).", true); return; } valor = Math.round(n * 100); }
  $(".mm-s").disabled = true;
  if (p.tipo === "massa") {
    let ok = 0; const erros = [];
    for (const [i, id] of p.ids.entries()) {
      $(".mm-p").textContent = "Processando " + (i + 1) + " de " + p.ids.length + "…";
      try { const r = await fetch(URL_ACAO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tipo: "status", nivel: NIVEL, id, valor: p.valor }) }); const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || "falhou"); ok++; const sw = tb.querySelector('input[data-acao="status"][data-id="' + CSS.escape(id) + '"]'); if (sw) sw.checked = p.valor === "ACTIVE"; } catch (err) { erros.push(err.message); }
    }
    pendente = null; modal.hidden = true; $(".mm-s").disabled = false;
    toast(ok + " de " + p.ids.length + (p.valor === "ACTIVE" ? " ativado(s)" : " desativado(s)") + " na Meta" + (erros.length ? " · erro: " + erros[0] : " ✓"), !!erros.length); return;
  }
  try {
    const r = await fetch(URL_ACAO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tipo: p.tipo, nivel: NIVEL, id: p.id, valor }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.erro || "falhou");
    if (p.tipo === "status") { p.el.checked = valor === "ACTIVE"; toast(valor === "ACTIVE" ? "Ligado na Meta ✓" : "Pausado na Meta ✓"); }
    else { p.el.dataset.cents = valor; p.el.innerHTML = reais(valor) + "<small>" + (p.tipoOrc === "diario" ? "Diário" : "Vitalício") + "</small>"; toast("Orçamento alterado na Meta ✓"); }
    pendente = null; modal.hidden = true;
  } catch (err) { toast(err.message, true); }
  $(".mm-s").disabled = false;
};
</script></div>`;
}

export const CSS_META = `
.mad{display:flex;align-items:center;gap:10px;min-width:0}.mad-t{display:flex;flex-direction:column;gap:4px;min-width:0}.mad-t>span{overflow:hidden;text-overflow:ellipsis}.mthumb{flex:none;width:46px;height:46px;border-radius:8px;overflow:hidden;background:var(--s3,#1b2438);display:grid;place-items:center;color:var(--mut,#8f9bb3);font-size:13px;text-decoration:none;border:1px solid var(--bd,#263149)}.mthumb img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .15s}.mthumb:hover img{transform:scale(1.08)}.mvend{align-self:flex-start;font-style:normal;font-size:11.5px;font-weight:700;color:#4ade80;background:#16a34a24;border:1px solid #22c55e55;border-radius:99px;padding:1px 8px;white-space:nowrap}[data-cor=claro] .mvend{color:#11804a;background:#e6f6ec;border-color:#b6e3c6}
/* ---- Meta Ads no visual da UTMify (medido em 15/12: fundo #161d31, cartão #283046, cabeçalho #343d55, borda #3b4253, azul #005ae3) ---- */
.mabas{display:flex;gap:12px;margin:0;align-items:flex-end}.mab2{position:relative;flex:1;display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--s1);border-radius:8px 8px 0 0;padding:11px 21px;min-width:0}
.mab2.on{padding:13px 21px;border-bottom:2px solid var(--pri);z-index:2}.mab2-a{display:flex;align-items:center;gap:9px;color:var(--mut);text-decoration:none;font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden}.mab2-a:after{content:"";position:absolute;inset:0}
.mab2.on .mab2-a{color:var(--pri3,#4d8dff)}.mab2-a em{font-style:normal;font-size:11.5px;color:var(--fraco);margin-left:2px}.mab2-a span{overflow:hidden;text-overflow:ellipsis}
.mab2 .nsel{position:relative;z-index:3;display:inline-flex;align-items:center;gap:4px;font-size:12px;background:#005ae333;color:#8fb6ff;border-radius:99px;padding:2px 4px 2px 10px;white-space:nowrap}.mab2 .nsel[hidden]{display:none}.mab2 .nsel b{font-weight:600}
.mab2 .nsel a,.mab2 .nsel button{color:#8fb6ff;text-decoration:none;font-weight:700;padding:0 6px;border-radius:99px;background:none;border:0;cursor:pointer;font-size:14px;line-height:1.2}.mab2 .nsel a:hover,.mab2 .nsel button:hover{background:#005ae366;color:#fff}
.mcard{background:var(--s1);border-radius:0 0 6px 6px;margin-bottom:16px}.mbarra{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--bd);flex-wrap:wrap}
.mbarra-e,.mbarra-d{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mbarra-d .mut{font-size:13px}
.mico{display:inline-grid;place-items:center;width:38px;height:38px;border-radius:5px;border:1px solid var(--bd2);background:transparent;color:var(--tx);cursor:pointer;list-style:none;padding:0}.mico:hover{background:var(--s2)}.mico::-webkit-details-marker{display:none}.mrecolhe.vira svg{transform:rotate(180deg)}
.btn.mprim{background:var(--pri);border:1px solid var(--pri);color:#fff;border-radius:5px;padding:9px 21px;font-weight:500;text-decoration:none}.btn.mprim:hover{filter:brightness(1.1)}
.mgest[hidden]{display:none}.mfiltros{padding:14px 16px;border-bottom:1px solid var(--bd)}.mfiltros[hidden]{display:none}
.mform{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px}.mform .uf span{display:block;font-size:12px;color:var(--tx);margin-bottom:6px}
.mform input,.mform select{width:100%;height:38px;background-color:var(--s1);border:1px solid var(--bd2);border-radius:5px;color:var(--tx);padding:7px 14px;font-size:14px}
.mcard .alerta{margin:12px 16px}
.mtab.tw{border:0;border-radius:0 0 6px 6px;margin:0;background:transparent}.mtab table{border-collapse:separate;border-spacing:0;width:100%}
.mtab th{background:var(--s2)!important;color:var(--tx);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:10px 28px;border-right:1px solid var(--bd);border-bottom:1px solid var(--bd);white-space:nowrap;text-align:left}
.mtab td{padding:10px 28px;border-right:1px solid var(--bd);border-bottom:1px solid var(--bd);text-align:right;color:var(--tx);white-space:nowrap}.mtab td.cnome{text-align:left;white-space:normal;min-width:170px;max-width:260px}
.mtab tfoot td{background:var(--s1)!important;font-weight:400;border-bottom:0}.mtab tfoot td b{font-weight:600}.mtab tfoot td.cck,.mtab tfoot td.cst{text-align:center;color:var(--tx)}
.mtab td.cck,.mtab td.cst{text-align:center}.orc{display:inline-flex;flex-direction:column;align-items:flex-end;text-align:right}.orc small{display:block;font-size:11px;margin:2px 0 0;align-self:flex-start}
.sw{width:42px;height:24px}.sw i:before{width:18px;height:18px}.sw input:checked+i{background:var(--pri)}.sw input:checked+i:before{transform:translateX(18px)}
.mtrack{border-radius:5px;padding:4px 10px;font-size:12px;font-weight:600}.mtrack.laranja{background:#ff9f4326;border-color:#ff9f4366;color:#ff9f43}
@media(max-width:900px){.mabas{gap:6px;overflow-x:auto}.mab2{padding:10px 12px}.mab2.on{padding:12px}.mtab th,.mtab td{padding:9px 14px}}
button.sec,.btn.sec{background:transparent;border-color:var(--bd2);color:var(--tx)}button.sec:hover,.btn.sec:hover{background:var(--s2)}button:disabled{opacity:.45;cursor:not-allowed}
.mabas a em{font-style:normal;font-size:11.5px;color:var(--fraco);margin-left:4px}.mabas a.on em{color:#93c5fd}.mabas .nsel{font-style:normal;font-size:11px;background:#2563eb33;color:#93c5fd;border-radius:99px;padding:1px 7px;margin-left:6px}
.mform{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.mtab td.cck,.mtab th.cck{width:34px;text-align:center;padding-left:12px}.mtab .ck,.mtab .ck-todos{width:16px;height:16px;accent-color:#3b82f6;cursor:pointer}
.mtab td.cnome{min-width:240px;max-width:380px}.mtab th[data-ord]{cursor:pointer;user-select:none}.mtab th.desc:after{content:" ↓"}.mtab th.asc:after{content:" ↑"}
.mtab tbody tr:hover td{background:var(--s2)}.mtab tbody tr{cursor:pointer}.mtab tr.fora{display:none}
.mtab td.cck,.mtab th.cck{position:sticky;left:0;z-index:2;min-width:44px;width:44px}.mtab td.cst,.mtab th.cst{position:sticky;left:44px;z-index:2;min-width:84px;width:84px}
.mtab td.cnome,.mtab th[data-ord="nome"]{position:sticky;left:128px;z-index:2;box-shadow:6px 0 8px -6px #0009}.mtab.sem-st td.cnome,.mtab.sem-st th[data-ord="nome"]{left:44px}
.mtab tbody td.cck,.mtab tbody td.cst,.mtab tbody td.cnome,.mtab tfoot td:nth-child(-n+3){background:var(--s1)}.mtab thead th.cck,.mtab thead th.cst,.mtab thead th[data-ord="nome"]{z-index:3;background:var(--s2)}
.mab{display:inline-flex;align-items:center;gap:2px}.abas .mab.on>a{color:#fff;border-bottom-color:var(--pri)}.abas .mab .nsel a{padding:0 5px;border:0;margin:0}
.mab .nsel{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:#2563eb33;color:#93c5fd;border-radius:99px;padding:2px 4px 2px 9px}.mab .nsel a{color:#93c5fd;text-decoration:none;font-weight:700;padding:0 5px;border-radius:99px}.mab .nsel a:hover{background:#2563eb55;color:#fff}
.mtrack{border-radius:99px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;border:1px solid}.mtrack.laranja{background:#f59e0b1f;border-color:#f59e0b66;color:#fbbf24}.mtrack.verde{background:#16a34a1f;border-color:#22c55e55;color:#4ade80}
.macoes{position:relative}.macoes summary{list-style:none;cursor:pointer}.macoes summary::-webkit-details-marker{display:none}.macoes-l{position:absolute;right:0;top:calc(100% + 6px);z-index:20;background:var(--s2);border:1px solid var(--bd2);border-radius:12px;padding:6px;display:flex;flex-direction:column;min-width:210px;box-shadow:0 18px 40px #0008}
.macoes-l button{background:none;border:0;color:var(--tx);text-align:left;padding:9px 10px;border-radius:8px;font:500 13.5px inherit;cursor:pointer}.macoes-l button:hover{background:#1e293b}
.mdlg{background:var(--s1);color:var(--tx);border:1px solid var(--bd2);border-radius:16px;padding:22px;width:min(520px,92vw)}.mdlg::backdrop{background:#020617b3}.mdlg h3{margin:0 0 6px}.mdlg-l{padding-left:18px;line-height:1.5}.mdlg-l li{margin:8px 0}.mdlg-l small{display:block;color:var(--mut)}
.cst{width:70px;text-align:left!important}.cst small.ef{display:block;font-size:10.5px;color:var(--aviso);margin-top:3px;white-space:normal;line-height:1.2}
.sw{position:relative;display:inline-block;width:38px;height:22px;cursor:pointer}.sw input{opacity:0;width:0;height:0;position:absolute}.sw i{position:absolute;inset:0;background:#334155;border-radius:99px;transition:.18s}
.sw i:before{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:.18s}.sw input:checked+i{background:var(--pri)}.sw input:checked+i:before{transform:translateX(16px)}
.sw.off{opacity:.35;cursor:not-allowed}.sw input:focus-visible+i{outline:2px solid #60a5fa;outline-offset:2px}
.corc{text-align:left!important}.orc{background:none;border:1px dashed transparent;color:var(--tx);padding:4px 6px;border-radius:8px;font:600 13px inherit;cursor:pointer}.orc small{color:var(--mut);font-weight:500;margin-left:2px}.orc:hover{border-color:var(--bd2);background:var(--s2)}
.msin{display:inline-block;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:99px;white-space:nowrap;width:auto;height:auto}.msin.verde{background:#16a34a2e;color:#4ade80}.msin.amar{background:#f59e0b26;color:#fbbf24}.msin.verm{background:#ef44442b;color:#f87171}.msin.cinza{background:#64748b2e;color:#94a3b8}
.mcols{position:relative}.mcols summary{list-style:none;cursor:pointer}.mcols summary::-webkit-details-marker{display:none}.mcols-l{position:absolute;right:0;top:calc(100% + 6px);z-index:20;background:var(--s2);border:1px solid var(--bd2);border-radius:12px;padding:10px 12px;display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;width:330px;box-shadow:0 18px 40px #0008}
.mcols-l label{font-size:13px;display:flex;gap:8px;align-items:center;white-space:nowrap}.mcols-l button{grid-column:1/-1;margin-top:6px}
.mpag[hidden]{display:none}.mpag{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:10px 2px;font-size:13px}.mpag span:last-child{display:flex;gap:6px}.mpag select{margin-left:6px}
.mhist{margin-top:14px}.mhist summary{cursor:pointer;font-weight:600}.mhist table{margin-top:10px}
.mmodal{position:fixed;inset:0;background:#020617b3;display:grid;place-items:center;z-index:100}.mmodal[hidden]{display:none}.mmodal-c{background:var(--s1);border:1px solid var(--bd2);border-radius:16px;padding:22px;width:min(420px,92vw);box-shadow:0 30px 70px #000a}
.mmodal-c h3{margin:0 0 6px;font-size:18px}.mm-in{display:block;margin:14px 0 4px}.mm-in span{display:block;font-size:12px;color:var(--mut);margin-bottom:6px}.mm-in input{width:100%;font-size:18px}.mm-b{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.mtoast{position:fixed;right:22px;bottom:22px;background:#14532d;border:1px solid #22c55e66;color:#fff;padding:12px 16px;border-radius:12px;font-weight:600;z-index:120;box-shadow:0 16px 40px #0009}.mtoast.erro{background:#7f1d1d;border-color:#ef444477}.mtoast[hidden]{display:none}
@media(max-width:1100px){.mform{grid-template-columns:1fr 1fr}}@media(max-width:700px){.mform{grid-template-columns:1fr}.mpag{flex-wrap:wrap}}
`;
