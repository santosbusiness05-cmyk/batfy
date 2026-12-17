// Tela Pedidos igual à da UTMify (15/12): filtros Status · Produto · Data de cadastro, tabela com as UTMs,
// linha de total no topo e, ao clicar na linha, a "Trilha da venda" (de onde veio, o que chegou, o que foi enviado à Meta).
import { PERIODOS_RESUMO, intervaloDoPeriodo } from "./resumo.js";
import { pedidosBump } from "./compras.js";

const FUSO_MS = -3 * 3600 * 1000;
const POR_PAGINA = 100;
export const STATUS_PEDIDO = { "": "Qualquer", pago: "Aprovadas", aguardando: "Pendentes", recusado: "Recusadas", reembolsado: "Reembolsadas", chargeback: "Chargeback" };
const NOME_STATUS = { pago: ["Aprovada", "ok"], aguardando: ["Pendente", "pend"], recusado: ["Recusada", "neg"], reembolsado: ["Reembolsada", "neg"], chargeback: ["Chargeback", "neg"] };
const TIPOS = { pix: "Pix", cartao: "Cartão", boleto: "Boleto", paypal: "PayPal" };
const ENVIO = { enviado: "Purchase enviado à Meta", fluxo_atual: "Purchase enviado à Meta (fluxo da Cakto)", pendente: "Envio pendente", falhou: "Falhou ao enviar", sem_token: "Sem token da Meta", desligado: "Não enviado (só gravar)", nao_se_aplica: "Não se aplica" };
const UTMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "src", "sck"];
const PERIODOS_PEDIDOS = Object.fromEntries(Object.entries(PERIODOS_RESUMO).filter(([p]) => p !== "total")); // a UTMify não tem Máximo aqui

const reais = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = (ms) => { const d = new Date(ms + FUSO_MS).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)} ${d.slice(11, 19)}`; };
export const liquidoDoPedido = (p) => (Number.isFinite(p.comissao_cents) && p.comissao_cents > 0 ? p.comissao_cents : (p.total_cents || 0) - (p.taxa_cents || 0));
const nomeProduto = (p) => ((p.produtos || [])[0] || {}).nome || "Produto";
const origemDe = (p) => p.atribuicao || p.rastreio || {};
const recebidoDe = (p) => {
  const [tipo, prov] = String(p.entrada || "").split(":");
  if (tipo === "webhook") return `Webhook ${prov ? prov[0].toUpperCase() + prov.slice(1) : ""}`.trim();
  if (tipo === "api") return "API (formato UTMify)";
  if (tipo === "importado") return "Importado do painel antigo";
  return p.entrada || "—";
};

export function lerFiltrosPedidos(q) {
  const p = PERIODOS_PEDIDOS[q.get("p")] ? q.get("p") : "hoje";
  const status = STATUS_PEDIDO[q.get("status")] !== undefined ? q.get("status") : "";
  const produto = (q.get("produto") || "").slice(0, 120);
  const pg = Math.max(1, Math.min(1000, parseInt(q.get("pg"), 10) || 1));
  return { p, status, produto, pg };
}
export function intervaloPedidos(f, agora = Date.now()) { return intervaloDoPeriodo(f.p, agora); }

// pedidos: do período (qualquer status). Devolve a lista filtrada, a página e o total da página de cima.
export function montarPedidos(pedidos, f) {
  const lista = pedidos
    .filter((p) => !f.status || p.status === f.status)
    .filter((p) => !f.produto || (p.produtos || []).some((x) => x.nome === f.produto))
    .sort((a, b) => b.criado_em - a.criado_em);
  const produtos = [...new Set(pedidos.flatMap((p) => (p.produtos || []).map((x) => x.nome).filter(Boolean)))].sort();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pg = Math.min(f.pg, paginas);
  const bump = pedidosBump(lista.filter((p) => p.status === "pago"));
  const total = { n: lista.length - bump.size, bruto: lista.reduce((s, p) => s + (p.total_cents || 0), 0), liquido: lista.reduce((s, p) => s + liquidoDoPedido(p), 0) };
  return { linhas: lista.slice((pg - 1) * POR_PAGINA, pg * POR_PAGINA), total, produtos, pg, paginas, bump };
}

function trilha(p) {
  const o = origemDe(p);
  const temUtm = UTMS.some((k) => o[k]);
  const meta = /fb|facebook|meta|insta|ig\b/i.test(`${o.utm_source || ""}`) || !!p.casou_por;
  return {
    venda: `${p.plataforma || "—"} · ${reais(p.total_cents)}`, recebido: recebidoDe(p), pedido: p.pedido_id,
    estado: `${(NOME_STATUS[p.status] || [p.status])[0]} · ${TIPOS[p.metodo] || p.metodo || "—"} · ${reais(p.total_cents)}`,
    criado: dataHora(p.criado_em), aprovado: p.aprovado_em ? dataHora(p.aprovado_em) : "", reembolsado: p.reembolsado_em ? dataHora(p.reembolsado_em) : "",
    produtos: (p.produtos || []).map((x) => `${x.nome || "Produto"}${x.quantidade > 1 ? ` ×${x.quantidade}` : ""}${x.precoCentavos ? ` · ${reais(x.precoCentavos)}` : ""}`),
    cliente: p.cliente_nome || "", email: p.cliente_email || "", pais: p.pais || "",
    campanha: temUtm ? (o.utm_campaign || "—") : "", conjunto: temUtm ? (o.utm_medium || "—") : "", anuncio: temUtm ? (o.utm_content || "—") : "", termo: o.utm_term || "",
    clique: meta ? `sim (Meta)${p.casou_por === "lead" ? " · ligada à visita pelo e-mail/telefone do formulário" : p.casou_por ? " · ligada à visita da página" : ""}` : "não",
    envio: ENVIO[p.capi_status] || p.capi_status || "—", envioDetalhe: p.capi_detalhe ? String(typeof p.capi_detalhe === "string" ? p.capi_detalhe : JSON.stringify(p.capi_detalhe)).slice(0, 300) : "",
    bruto: reais(p.total_cents), taxa: reais(p.taxa_cents || 0), liquido: reais(liquidoDoPedido(p)),
  };
}

export function htmlPedidosUtmify(d, f, { esc, atualizado = "Atualizado agora mesmo" }) {
  const sel = (nome, rotulo, opcoes, atual) => `<label class="uf"><span>${rotulo}</span><select name="${nome}" onchange="this.form.submit()">${Object.entries(opcoes).map(([v, t]) => `<option value="${esc(v)}"${v === atual ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  const produtos = Object.fromEntries([["", "Qualquer"], ...d.produtos.map((x) => [x, x])]);
  const filtros = `<form class="ufs pd-fs" method="get">${sel("status", "Status", STATUS_PEDIDO, f.status)}${sel("produto", "Produto", produtos, f.produto)}${sel("p", "Data de cadastro", PERIODOS_PEDIDOS, f.p)}</form>`;
  const td = (v, cls = "") => `<td${cls ? ` class="${cls}"` : ""}>${v === undefined || v === null || v === "" ? `<span class="pd-na">N/A</span>` : esc(v)}</td>`;
  const linhas = d.linhas.map((p, i) => {
    const o = origemDe(p);
    const [st, cls] = NOME_STATUS[p.status] || [p.status, ""];
    const mais = ((p.produtos || []).length > 1 ? ` <em>+${p.produtos.length - 1}</em>` : "") + (d.bump && d.bump.has(p) ? ` <span class="pd-bump" title="Comprado junto com outro pedido do mesmo cliente: conta na mesma venda">order bump</span>` : "");
    return `<tr data-i="${i}" tabindex="0"><td class="pd-d">${dataHora(p.criado_em)}</td><td><span class="pd-s ${cls}">${st}</span></td><td class="pd-pr">${esc(nomeProduto(p))}${mais}</td>`
      + `<td class="pd-n">${reais(p.total_cents)}</td><td class="pd-n">${reais(liquidoDoPedido(p))}</td>${td(TIPOS[p.metodo] || p.metodo)}${td(p.cliente_email, "pd-e")}`
      + UTMS.map((k) => td(o[k], "pd-u")).join("") + `</tr>`;
  }).join("");
  const n = d.total.n;
  const totalRow = `<tr class="pd-tot"><td>${n.toLocaleString("pt-BR")} ${n === 1 ? "VENDA" : "VENDAS"}${d.bump && d.bump.size ? `<small class="pd-tn"> · ${d.total.n + d.bump.size} pedidos</small>` : ""}</td><td></td><td></td><td class="pd-n">${reais(d.total.bruto)}</td><td class="pd-n">${reais(d.total.liquido)}</td>${"<td></td>".repeat(2 + UTMS.length)}</tr>`;
  const vazio = `<tr class="pd-vazio"><td colspan="${7 + UTMS.length}">Nenhum pedido com esses filtros.</td></tr>`;
  const link = (pg) => { const q = new URLSearchParams({ p: f.p, status: f.status, produto: f.produto, pg: String(pg) }); return `?${q}`; };
  const pag = d.paginas > 1 ? `<div class="pd-pag"><span>Página ${d.pg} de ${d.paginas}</span>${d.pg > 1 ? `<a class="btn sec" href="${esc(link(d.pg - 1))}">‹ Anterior</a>` : ""}${d.pg < d.paginas ? `<a class="btn sec" href="${esc(link(d.pg + 1))}">Próxima ›</a>` : ""}</div>` : "";
  const json = JSON.stringify(d.linhas.map(trilha)).replace(/</g, "\\u003c");
  const cab = ["Data", "Status", "Produto", "Fat. Bruto", "Fat. Líquido", "Tipo", "E-mail", ...UTMS].map((h, i) => `<th${i === 3 || i === 4 ? ' class="pd-n"' : ""}>${h}</th>`).join("");
  return `<div class="uc ubar pd-top"><div class="ubar-t"><span class="pd-h"><b>Pedidos</b><small>Use essa tela para visualizar os últimos pedidos registrados na sua conta.</small></span><span><small>${esc(atualizado)}</small><a class="btn" href="">Atualizar</a></span></div>${filtros}</div>
<div class="uc pd-card"><div class="pd-w"><table class="pd-tab"><thead><tr>${cab}</tr></thead><tbody>${n ? totalRow + linhas : vazio}</tbody></table></div>${pag}</div>
<div class="pd-fundo" hidden></div><aside class="pd-trilha" hidden aria-label="Trilha da venda"><div class="pd-tt"><b>Trilha da venda</b><button type="button" class="pd-x" aria-label="Fechar">✕</button></div><div class="pd-tc"></div></aside>
<script type="application/json" id="pd-dados">${json}</script>
<script>
(() => {
  const dados = JSON.parse(document.getElementById("pd-dados").textContent);
  const aside = document.querySelector(".pd-trilha"), fundo = document.querySelector(".pd-fundo"), corpo = aside.querySelector(".pd-tc");
  const e = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const linha = (k, v) => v ? \`<div class="pd-l"><span>\${k}</span><b>\${e(v)}</b></div>\` : "";
  const bloco = (titulo, html) => \`<section class="pd-b"><h4>\${titulo}</h4>\${html}</section>\`;
  function abrir(i) {
    const t = dados[i]; if (!t) return;
    const origem = t.campanha ? linha("Campanha", t.campanha) + linha("Conjunto", t.conjunto) + linha("Anúncio", t.anuncio) + linha("utm_term", t.termo) : \`<p class="pd-na">Sem campanha · UTMs vazias</p>\`;
    corpo.innerHTML = bloco("Venda", linha("Plataforma · valor", t.venda) + linha("Pedido", t.pedido))
      + bloco("Recebido da plataforma", linha("Integração", t.recebido) + linha("Criado em", t.criado) + linha("Aprovado em", t.aprovado) + linha("Reembolsado em", t.reembolsado))
      + bloco("Estado atual", linha("Status · meio · valor", t.estado))
      + bloco("Produtos", t.produtos.map((p) => \`<div class="pd-l"><b>\${e(p)}</b></div>\`).join(""))
      + bloco("Cliente", linha("Nome", t.cliente) + linha("E-mail", t.email) + linha("País", t.pais))
      + bloco("De onde veio", origem)
      + bloco("Clique de anúncio", linha("Veio de anúncio", t.clique))
      + bloco("Enviado para as plataformas de anúncio", linha("Meta", t.envio) + linha("Detalhe", t.envioDetalhe))
      + bloco("Valores usados no lucro", linha("Fat. bruto", t.bruto) + linha("Taxas", t.taxa) + linha("Fat. líquido", t.liquido));
    aside.hidden = false; fundo.hidden = false;
  }
  const fechar = () => { aside.hidden = true; fundo.hidden = true; };
  document.querySelector(".pd-tab").addEventListener("click", (ev) => { const tr = ev.target.closest("tr[data-i]"); if (tr) abrir(+tr.dataset.i); });
  document.querySelector(".pd-tab").addEventListener("keydown", (ev) => { const tr = ev.target.closest("tr[data-i]"); if (tr && ev.key === "Enter") abrir(+tr.dataset.i); });
  aside.querySelector(".pd-x").onclick = fechar; fundo.onclick = fechar;
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") fechar(); });
})();
</script>`;
}

export const CSS_PEDIDOS = `
.ubar-t .pd-h{display:flex;flex-direction:column;align-items:flex-start;gap:3px}.pd-h b{font-size:17px}.pd-trilha[hidden],.pd-fundo[hidden]{display:none!important}.pd-h small{color:var(--mut);font-size:12.5px;font-weight:400}
.pd-fs{grid-template-columns:repeat(3,minmax(0,220px))!important}
.pd-card{padding:0!important;overflow:hidden}.pd-w{overflow:auto;max-height:calc(100vh - 290px)}
.pd-tab{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
.pd-tab th{position:sticky;top:0;z-index:1;background:var(--s2);color:var(--tx);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;text-align:left;padding:12px 20px;white-space:nowrap;border-bottom:1px solid var(--bd)}
.pd-tab td{padding:11px 20px;border-bottom:1px solid var(--bd);white-space:nowrap;color:var(--tx)}
.pd-tab tbody tr[data-i]{cursor:pointer}.pd-tab tbody tr[data-i]:hover td,.pd-tab tbody tr[data-i]:focus td{background:var(--s2);outline:none}
.pd-n{text-align:right!important;font-variant-numeric:tabular-nums}.pd-d{color:var(--mut);font-variant-numeric:tabular-nums}
.pd-pr{max-width:220px;overflow:hidden;text-overflow:ellipsis;font-weight:600}.pd-pr em{font-style:normal;color:#93c5fd;font-size:11px}.pd-bump{margin-left:6px;padding:1px 7px;border-radius:99px;font-size:10.5px;font-weight:600;background:#7367f026;color:#a39dfb}
.pd-u,.pd-e{max-width:220px;overflow:hidden;text-overflow:ellipsis;color:var(--mut)}.pd-na{color:var(--fraco,#676d7d)}
.pd-tn{text-transform:none;font-weight:500;color:var(--mut)}.pd-tot td{font-weight:700;font-size:12px;text-transform:uppercase;background:var(--s1)}.pd-vazio td{text-align:center;color:var(--mut);padding:30px}
.pd-s{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;background:#28c76f1f;color:#28c76f}.pd-s.pend{background:#ff9f431f;color:#ff9f43}.pd-s.neg{background:#ea54551f;color:#ea5455}
.pd-pag{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 16px;color:var(--mut);font-size:13px}
.pd-fundo{position:fixed;inset:0;background:#0009;z-index:60}
.pd-trilha{position:fixed;top:0;right:0;bottom:0;width:min(440px,100vw);background:var(--s1);border-left:1px solid var(--bd);z-index:61;display:flex;flex-direction:column;box-shadow:-8px 0 30px #0006}
.pd-tt{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid var(--bd)}.pd-tt b{font-size:16px}
.pd-x{background:transparent!important;border:0!important;color:var(--tx)!important;font-size:16px;min-height:0;padding:4px 8px}
.pd-tc{overflow:auto;padding:6px 20px 24px}.pd-b{padding:14px 0;border-bottom:1px solid var(--bd)}.pd-b h4{margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--mut)}
.pd-l{display:flex;justify-content:space-between;gap:14px;padding:3px 0;font-size:13px}.pd-l span{color:var(--mut)}.pd-l b{font-weight:600;text-align:right;word-break:break-word}
@media(max-width:700px){.pd-fs{grid-template-columns:1fr!important}.pd-w{max-height:none}}
`;
