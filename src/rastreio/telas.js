// Telas que faltavam da UTMify (14/12): Campanhas (Contas/Campanhas), UTMs, Relatórios (dia/hora).
// Tudo calculado com o que existe de verdade: pedidos do banco + gasto por campanha guardado no KV (gasto-meta:/meta:/gasto-utmify:).
// Conjuntos e anúncios: o detalhe por anúncio está na tela Campanhas, nível Anúncios.
import { nomeCampanhaDaUtm } from "./gasto.js";
import { pedidosBump } from "./compras.js";

const FUSO_MS = 3 * 3600 * 1000;
export const AGRUPAR_UTM = { utm_campaign: "utm_campaign", utm_medium: "utm_medium", utm_content: "utm_content", utm_source: "utm_source", utm_term: "utm_term", src: "src" };

const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const pct = (v) => (v === null || !Number.isFinite(v) ? "N/A" : `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const razao = (v) => (v === null || !Number.isFinite(v) ? "N/A" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const diaDe = (ms) => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

// líquido de um pedido pago (o mesmo do Resumo: total − taxa da plataforma)
const liquido = (p) => p.total_cents - (p.taxa_cents || 0);

// Métricas de uma linha (todas em centavos): vendas, faturamento, gasto, despesas, cliques, impressões.
export function metricas({ vendas = 0, fat = 0, gasto = 0, despesas = 0, cliques = 0, impressoes = 0 }) {
  const custo = gasto + despesas;
  const lucro = fat - custo;
  return {
    vendas, fat, gasto, despesas, lucro, cliques, impressoes,
    cpa: vendas && gasto ? Math.round(gasto / vendas) : null,
    roas: gasto ? fat / gasto : null, roi: custo ? fat / custo : null, // ROI da UTMify = faturamento ÷ gastos totais
    margem: fat ? lucro / fat : null,
    cpc: cliques ? Math.round(gasto / cliques) : null, ctr: impressoes ? cliques / impressoes : null, cpm: impressoes ? Math.round((gasto * 1000) / impressoes) : null,
  };
}

// ---------- Campanhas ----------
// dias = [{ dia, campanhas: [{conta, campanha, campanha_id, gasto (reais), cliques, impressoes}] }]
export function montarCampanhas(dias, pedidos, { conta = "", nome = "" } = {}) {
  const por = new Map();
  const chave = (c) => String(c || "").trim().toLowerCase();
  for (const d of dias) for (const c of d.campanhas || []) {
    const k = chave(c.campanha);
    if (!k) continue;
    const x = por.get(k) || { campanha: c.campanha, conta: c.conta || "", id: c.campanha_id || "", gasto: 0, cliques: 0, impressoes: 0, vendas: 0, fat: 0 };
    x.gasto += Math.round((Number(c.gasto) || 0) * 100); x.cliques += Number(c.cliques) || 0; x.impressoes += Number(c.impressoes) || 0;
    if (!x.conta && c.conta) x.conta = c.conta;
    por.set(k, x);
  }
  let semCampanha = 0;
  const bump = pedidosBump(pedidos.filter((p) => p.status === "pago")); // order bump = mesma venda (igual à UTMify)
  for (const p of pedidos) {
    if (p.status !== "pago") continue;
    const k = nomeCampanhaDaUtm(p.atribuicao && p.atribuicao.utm_campaign);
    const x = k && por.get(k);
    if (x) { x.vendas += bump.has(p) ? 0 : 1; x.fat += liquido(p); } else if (k) semCampanha++;
  }
  let linhas = [...por.values()];
  if (conta) linhas = linhas.filter((x) => x.conta === conta);
  if (nome) linhas = linhas.filter((x) => chave(x.campanha).includes(chave(nome)));
  linhas = linhas.map((x) => ({ ...x, ...metricas(x) })).sort((a, b) => b.gasto - a.gasto || b.fat - a.fat);
  const total = metricas(linhas.reduce((t, x) => ({ vendas: t.vendas + x.vendas, fat: t.fat + x.fat, gasto: t.gasto + x.gasto, cliques: t.cliques + x.cliques, impressoes: t.impressoes + x.impressoes }), { vendas: 0, fat: 0, gasto: 0, cliques: 0, impressoes: 0 }));
  const contas = [...new Set([...por.values()].map((x) => x.conta).filter(Boolean))].sort();
  return { linhas, total, contas, semCampanha };
}

export function montarContas(campanhas) {
  const por = new Map();
  for (const x of campanhas.linhas) {
    const k = x.conta || "(sem conta)";
    const t = por.get(k) || { conta: k, campanhas: 0, vendas: 0, fat: 0, gasto: 0, cliques: 0, impressoes: 0 };
    t.campanhas++; t.vendas += x.vendas; t.fat += x.fat; t.gasto += x.gasto; t.cliques += x.cliques; t.impressoes += x.impressoes;
    por.set(k, t);
  }
  return [...por.values()].map((t) => ({ ...t, ...metricas(t) })).sort((a, b) => b.gasto - a.gasto);
}

// ---------- UTMs ----------
export function montarUtms(pedidos, dias, { agrupar = "utm_campaign", texto = "" } = {}) {
  const campo = AGRUPAR_UTM[agrupar] ? agrupar : "utm_campaign";
  const gastoCamp = new Map();
  if (campo === "utm_campaign") for (const d of dias) for (const c of d.campanhas || []) {
    const k = String(c.campanha || "").trim().toLowerCase();
    const g = gastoCamp.get(k) || { gasto: 0, cliques: 0, impressoes: 0 };
    g.gasto += Math.round((Number(c.gasto) || 0) * 100); g.cliques += Number(c.cliques) || 0; g.impressoes += Number(c.impressoes) || 0;
    gastoCamp.set(k, g);
  }
  const por = new Map();
  const bump = pedidosBump(pedidos.filter((p) => p.status === "pago"));
  for (const p of pedidos) {
    if (p.status !== "pago") continue;
    const bruto = (p.atribuicao && p.atribuicao[campo]) || "";
    const nome = campo === "utm_campaign" ? String(bruto).split("|")[0].trim() : String(bruto).trim();
    const k = nome.toLowerCase() || "(sem valor)";
    const x = por.get(k) || { nome: nome || "(sem valor)", vendas: 0, fat: 0 };
    x.vendas += bump.has(p) ? 0 : 1; x.fat += liquido(p);
    por.set(k, x);
  }
  let linhas = [...por.entries()].map(([k, x]) => ({ ...x, ...metricas({ ...x, ...(gastoCamp.get(k) || {}) }) }));
  if (texto) linhas = linhas.filter((x) => x.nome.toLowerCase().includes(texto.toLowerCase()));
  linhas.sort((a, b) => b.fat - a.fat);
  const total = metricas(linhas.reduce((t, x) => ({ vendas: t.vendas + x.vendas, fat: t.fat + x.fat, gasto: t.gasto + x.gasto, cliques: t.cliques + x.cliques, impressoes: t.impressoes + x.impressoes }), { vendas: 0, fat: 0, gasto: 0, cliques: 0, impressoes: 0 }));
  return { campo, linhas, total };
}

// ---------- Relatórios ----------
// por "dia": uma linha por dia do período (gasto do KV, despesas manuais, vendas do banco); por "hora": 24 linhas (gasto não tem hora → só vendas)
export function montarRelatorio(pedidos, dias, despesas, { por = "dia", listaDias = null } = {}) {
  const bump = pedidosBump(pedidos.filter((p) => p.status === "pago"));
  if (por === "hora") {
    const h = Array.from({ length: 24 }, (_, i) => ({ chave: `${String(i).padStart(2, "0")}:00`, vendas: 0, fat: 0 }));
    for (const p of pedidos) if (p.status === "pago") { const x = h[new Date(p.criado_em - FUSO_MS).getUTCHours()]; x.vendas += bump.has(p) ? 0 : 1; x.fat += liquido(p); }
    return { por, linhas: h.map((x) => ({ ...x, ...metricas(x) })) };
  }
  const m = new Map();
  const linha = (d) => m.get(d) || m.set(d, { chave: d, vendas: 0, fat: 0, gasto: 0, despesas: 0, cliques: 0, impressoes: 0 }).get(d);
  for (const d of listaDias || []) linha(d);
  for (const d of dias) if (d.fonte) { const x = linha(d.dia); x.gasto += Math.round((Number(d.gasto) || 0) * 100); x.cliques += Number(d.cliques) || 0; x.impressoes += Number(d.impressoes) || 0; }
  for (const p of pedidos) if (p.status === "pago") { const x = linha(diaDe(p.criado_em)); x.vendas += bump.has(p) ? 0 : 1; x.fat += liquido(p); }
  for (const e of despesas || []) if (!listaDias || listaDias.includes(e.dia)) linha(e.dia).despesas += e.cents;
  const linhas = [...m.values()].sort((a, b) => a.chave.localeCompare(b.chave)).map((x) => ({ ...x, ...metricas(x) }));
  const total = metricas(linhas.reduce((t, x) => ({ vendas: t.vendas + x.vendas, fat: t.fat + x.fat, gasto: t.gasto + x.gasto, despesas: t.despesas + x.despesas, cliques: t.cliques + x.cliques, impressoes: t.impressoes + x.impressoes }), { vendas: 0, fat: 0, gasto: 0, despesas: 0, cliques: 0, impressoes: 0 }));
  return { por, linhas, total };
}

// ---------- HTML ----------
const COLS = [
  ["vendas", "Vendas", (x) => num(x.vendas)], ["cpa", "CPA", (x) => (x.cpa === null ? "N/A" : reais(x.cpa))], ["gasto", "Gastos", (x) => reais(x.gasto)],
  ["fat", "Faturamento", (x) => reais(x.fat)], ["lucro", "Lucro", (x) => `<span class="${x.lucro > 0 ? "pos" : x.lucro < 0 ? "neg" : ""}">${reais(x.lucro)}</span>`],
  ["roas", "ROAS", (x) => razao(x.roas)], ["margem", "Margem", (x) => pct(x.margem)], ["roi", "ROI", (x) => razao(x.roi)],
  ["cpc", "CPC", (x) => (x.cpc === null ? "N/A" : reais(x.cpc))], ["ctr", "CTR", (x) => pct(x.ctr)], ["cpm", "CPM", (x) => (x.cpm === null ? "N/A" : reais(x.cpm))],
  ["impressoes", "Impressões", (x) => num(x.impressoes)], ["cliques", "Cliques", (x) => num(x.cliques)],
];
const CSV_COLS = { vendas: (x) => x.vendas, cpa: (x) => (x.cpa === null ? "" : x.cpa / 100), gasto: (x) => x.gasto / 100, despesas: (x) => (x.despesas || 0) / 100, fat: (x) => x.fat / 100, lucro: (x) => x.lucro / 100, roas: (x) => (x.roas === null ? "" : x.roas.toFixed(2)), margem: (x) => (x.margem === null ? "" : (x.margem * 100).toFixed(2)), roi: (x) => (x.roi === null ? "" : x.roi.toFixed(2)), cpc: (x) => (x.cpc === null ? "" : x.cpc / 100), ctr: (x) => (x.ctr === null ? "" : (x.ctr * 100).toFixed(2)), cpm: (x) => (x.cpm === null ? "" : x.cpm / 100), impressoes: (x) => x.impressoes, cliques: (x) => x.cliques };

export function csv(primeiras, linhas, colunas) {
  const q = (v) => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const cab = [...primeiras.map((p) => p[0]), ...colunas].join(";");
  const corpo = linhas.map((x) => [...primeiras.map((p) => p[1](x)), ...colunas.map((c) => CSV_COLS[c](x))].map(q).join(";"));
  return "﻿" + [cab, ...corpo].join("\n");
}

function tabela(primeiras, linhas, total, esc, cols = COLS) {
  const th = [...primeiras.map((p) => `<th class="esq">${p[0]}</th>`), ...cols.map((c) => `<th>${c[1]}</th>`)].join("");
  const tr = linhas.map((x) => `<tr>${primeiras.map((p) => `<td class="esq">${p[1](x, esc)}</td>`).join("")}${cols.map((c) => `<td>${c[2](x)}</td>`).join("")}</tr>`).join("");
  const tt = total ? `<tfoot><tr><td class="esq" colspan="${primeiras.length}"><b>Total</b> <span class="mut">(${num(linhas.length)})</span></td>${cols.map((c) => `<td><b>${c[2](total)}</b></td>`).join("")}</tr></tfoot>` : "";
  return `<div class="tw tela-t"><table><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="${primeiras.length + cols.length}" class="vazio">Nada no período.</td></tr>`}</tbody>${tt}</table></div>`;
}

const sel = (nome, rotulo, opcoes, atual, esc) => `<label class="uf"><span>${rotulo}</span><select name="${nome}" onchange="this.form.submit()">${Object.entries(opcoes).map(([v, t]) => `<option value="${esc(v)}"${v === atual ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const cabeca = (titulo, sub, acoes = "") => `<div class="titulo"><div><h1>${titulo}</h1><p class="mut">${sub}</p></div><div class="acoes-t">${acoes}</div></div>`;

export function htmlCampanhas(d, { base, esc, filtros, periodos }) {
  const abas = `<nav class="abas"><a href="${base}/campanhas?aba=contas&p=${filtros.p}" class="${filtros.aba === "contas" ? "on" : ""}">Contas</a><a href="${base}/campanhas?aba=campanhas&p=${filtros.p}" class="${filtros.aba !== "contas" ? "on" : ""}">Campanhas</a><a href="${base}/criativos">Anúncios (Criativos) ↗</a></nav>`;
  const form = `<form class="ufs filtros-t" method="get"><input type="hidden" name="aba" value="${esc(filtros.aba)}">
${filtros.aba === "contas" ? "" : `<label class="uf"><span>Nome da campanha</span><input name="nome" value="${filtros.nome ? esc(filtros.nome) : ""}" placeholder="Filtrar por nome"></label>`}
${sel("p", "Período de Visualização", periodos, filtros.p, esc)}${sel("conta", "Conta de Anúncio", { "": "Qualquer", ...Object.fromEntries(d.campanhas.contas.map((c) => [c, c])) }, filtros.conta, esc)}</form>`;
  const aviso = d.campanhas.semCampanha ? `<div class="alerta">${num(d.campanhas.semCampanha)} venda(s) com utm_campaign que não bate com nenhuma campanha com gasto no período (aparecem em UTMs).</div>` : "";
  const corpo = filtros.aba === "contas"
    ? tabela([["Conta", (x) => `<b>${esc(x.conta)}</b>`], ["Campanhas", (x) => num(x.campanhas)]], d.contas, d.campanhas.total, esc)
    : tabela([["Campanha", (x) => `<b>${esc(x.campanha)}</b><small>${esc(x.conta)}</small>`]], d.campanhas.linhas, d.campanhas.total, esc);
  return `<div class="pagina">${cabeca("Campanhas", "Gasto de cada campanha (lido da API da Meta pelo Batfy, de hora em hora) ao lado das vendas que vieram dela")}${abas}<div class="painelc">${form}</div>${aviso}${corpo}
<p class="mut nota-t">Vendas e faturamento: vendas pagas cuja utm_campaign tem o nome da campanha. Faturamento = líquido (total − taxa da plataforma).</p></div>`;
}

export function htmlUtms(d, { base, esc, filtros, periodos, csvHref }) {
  const form = `<form class="ufs filtros-t" method="get"><label class="uf"><span>Contém texto</span><input name="texto" value="${filtros.texto ? esc(filtros.texto) : ""}" placeholder="Filtrar"></label>
${sel("p", "Período de Visualização", periodos, filtros.p, esc)}${sel("agrupar", "Agrupar por", AGRUPAR_UTM, d.campo, esc)}</form>`;
  const nota = d.campo === "utm_campaign" ? "Gasto, CPC, CTR e CPM só existem agrupando por campanha (a Meta informa o gasto por campanha)." : "Agrupado por este parâmetro só dá para ver vendas e faturamento: o gasto da Meta vem por campanha.";
  return `<div class="pagina">${cabeca("Relatório de UTMs", "Vendas pagas agrupadas pelo parâmetro que veio no link", `<a class="btn b2" href="${csvHref}">Exportar CSV</a>`)}<div class="painelc">${form}</div>
${tabela([[esc(d.campo).toUpperCase(), (x) => `<b>${esc(x.nome)}</b>`]], d.linhas, d.total, esc)}<p class="mut nota-t">${nota}</p></div>`;
}

const SEM_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const COL = Object.fromEntries(COLS.map((c) => [c[0], c]));
const COLS_REL_CURTAS = [COL.vendas, COL.fat, COL.gasto, COL.lucro, COL.roas, COL.cpa];
const COLS_REL_TODAS = [COL.vendas, COL.fat, COL.gasto, COL.lucro, COL.roas, COL.cpa, COL.margem, COL.roi, COL.cpc, COL.ctr, COL.cpm, COL.impressoes, COL.cliques];
const vazio = (x) => !x.vendas && !x.gasto && !x.despesas;
// Relatório enxuto (14/12: "relatórios tá muito confuso"): totais em cartões, dia mais recente primeiro, dias vazios escondidos, 6 colunas; o resto em "todas as colunas" e no CSV.
export function htmlRelatorios(d, { esc, filtros, periodos, csvHref, linkTodas }) {
  const form = `<form class="ufs filtros-t" method="get">${sel("por", "Ver", { dia: "Dia a dia", hora: "Por hora do dia" }, d.por, esc)}${sel("p", "Período", periodos, filtros.p, esc)}${filtros.todas ? `<input type="hidden" name="colunas" value="todas">` : ""}</form>`;
  const cabe = cabeca("Relatórios", d.por === "hora" ? "Em que horário as vendas acontecem" : "Quanto entrou, quanto foi gasto e o que sobrou, dia a dia", `<a class="btn b2" href="${csvHref}">Exportar CSV</a>`);
  if (d.por === "hora") {
    const max = Math.max(1, ...d.linhas.map((x) => x.vendas));
    const linhas = d.linhas.map((x) => `<tr${x.vendas ? "" : ' class="apagada"'}><td class="esq"><b>${x.chave}</b></td><td class="esq barra-t"><i style="width:${((x.vendas / max) * 100).toFixed(1)}%"></i></td><td>${num(x.vendas)}</td><td>${reais(x.fat)}</td></tr>`).join("");
    return `<div class="pagina">${cabe}<div class="painelc">${form}</div><div class="tw tela-t"><table><thead><tr><th class="esq">Hora</th><th class="esq"></th><th>Vendas</th><th>Faturamento</th></tr></thead><tbody>${linhas}</tbody></table></div>
<p class="mut nota-t">A Meta entrega o gasto por dia, por isso aqui só aparecem as vendas.</p></div>`;
  }
  const t = d.total;
  const k = (rot, val, cls = "", sub = "") => `<div class="uc k-t"><span>${rot}</span><b class="${cls}">${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const cards = `<div class="kpis-t">${k("Faturamento líquido", reais(t.fat), "", `${num(t.vendas)} venda(s)`)}${k("Gasto com anúncios", reais(t.gasto), "", t.cpa === null ? "" : `CPA ${reais(t.cpa)}`)}${k("Lucro", reais(t.lucro), t.lucro > 0 ? "pos" : t.lucro < 0 ? "neg" : "", `margem ${pct(t.margem)}`)}${k("ROAS", razao(t.roas))}</div>`;
  const comMovimento = d.linhas.filter((x) => !vazio(x)).reverse();
  const escondidos = d.linhas.length - comMovimento.length;
  const cols = filtros.todas ? COLS_REL_TODAS : COLS_REL_CURTAS;
  const tab = tabela([["Dia", (x) => `<b>${br(x.chave).slice(0, 5)}</b> <span class="mut">${SEM_CURTA[new Date(`${x.chave}T12:00:00Z`).getUTCDay()]}</span>`]], comMovimento, d.total, esc, cols);
  const rod = [escondidos ? `${num(escondidos)} dia(s) sem venda nem gasto não aparecem.` : "", "Lucro = faturamento líquido − gasto com anúncios.", `<a href="${linkTodas}">${filtros.todas ? "Ver menos colunas" : "Ver todas as colunas (margem, ROI, CPC, CTR, CPM, impressões, cliques)"}</a>`].filter(Boolean).join(" ");
  return `<div class="pagina">${cabe}<div class="painelc">${form}</div>${cards}${tab}<p class="mut nota-t">${rod}</p></div>`;
}

export const CSS_TELAS = `
.tela-t{background:var(--s1);border:1px solid var(--bd);border-radius:var(--r)}.tela-t th,.tela-t td{text-align:right;white-space:nowrap;padding:10px 12px}
.tela-t th.esq,.tela-t td.esq{text-align:left;white-space:normal}.tela-t td.esq small{display:block;color:var(--mut);font-size:11.5px;margin-top:2px}
.tela-t thead th{position:sticky;top:0;background:var(--s2);font-size:11.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--mut);z-index:1}
.tela-t tfoot td{background:var(--s2);border-top:1px solid var(--bd2)}.tela-t td.esq b{font-weight:600}.tela-t .pos{color:#4ade80}.tela-t .neg{color:#ff8a8e}
.tela-t{max-height:calc(100vh - 260px)}.filtros-t{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}.nota-t{font-size:12px;margin:10px 2px 0}
.acoes-t{display:flex;gap:8px}.alerta{margin-bottom:12px}
.kpis-t{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:14px}.k-t{padding:14px 16px}.k-t span{display:block;font-size:12px;color:var(--mut);margin-bottom:6px}
.k-t b{font-size:clamp(18px,1.5vw,30px);font-variant-numeric:tabular-nums}.k-t b.pos{color:#4ade80}.k-t b.neg{color:#ff8a8e}.k-t small{display:block;color:var(--mut);font-size:12px;margin-top:4px}
.tela-t tr.apagada td{color:var(--fraco)}.barra-t{width:45%}.barra-t i{display:block;height:8px;border-radius:99px;background:linear-gradient(90deg,#3b82f6,#60a5fa);min-width:2px}
@media(max-width:1100px){.kpis-t{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
