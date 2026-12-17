// Tela Eventos (14/12, ideia do UTMizey/RedTrack): tudo que chegou pelos webhooks e pela API, com o que o Batfy fez.
// Serve para ver na hora se uma venda da Cakto entrou, se algum evento foi ignorado e por quê.
export const RESULTADOS = {
  gravado: ["Venda nova", "ok"], atualizado: ["Atualizado", "ok"], repetido: ["Repetido", "neutro"], duplicado: ["Duplicado", "neutro"], ignorado: ["Ignorado", "neutro"],
  recuperacao: ["Recuperação", "info"], recusado: ["Recusado", "erro"], erro: ["Erro", "erro"],
};
const EVENTOS = { purchase_approved: "Compra aprovada", purchase_refused: "Compra recusada", refund: "Reembolso", refund_requested: "Pedido de reembolso", chargeback: "Chargeback",
  pix_gerado: "Pix gerado", boleto_gerado: "Boleto gerado", checkout_abandonment: "Checkout abandonado", pix_expired: "Pix expirado", paid: "Pago", waiting_payment: "Aguardando", refused: "Recusado", refunded: "Reembolsado", chargedback: "Chargeback" };
const reais = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const quando = (ms) => new Date(ms - 3 * 3600000).toISOString().replace(/^\d{4}-(\d\d)-(\d\d)T(\d\d:\d\d:\d\d).*/, "$2/$1 $3");
const WEBHOOKS = { kiwify: "Kiwify (webhook)", hotmart: "Hotmart (webhook)", perfectpay: "PerfectPay (webhook)", tmb: "TMB (webhook)" };
const origemTxt = (o) => (o === "cakto" ? "Cakto (webhook)" : WEBHOOKS[o] || (o.startsWith("api:") ? `API · ${o.slice(4)}` : o));

export function htmlEventos(d, { base, esc, filtros, periodos, agora = Date.now() }) {
  const op = (nome, rotulo, opcoes, atual) => `<label class="uf"><span>${rotulo}</span><select name="${nome}" onchange="this.form.submit()">${Object.entries(opcoes).map(([v, t]) => `<option value="${esc(v)}"${v === atual ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  const origens = Object.fromEntries([["", "Todas"], ...[...new Set([...d.ultimos.map((x) => x.origem), "cakto"])].map((o) => [o, origemTxt(o)])]);
  const form = `<form class="ufs filtros-t" method="get">${op("p", "Período", periodos, filtros.p)}${op("origem", "Origem", origens, filtros.origem)}${op("resultado", "Resultado", { "": "Todos", ...Object.fromEntries(Object.entries(RESULTADOS).map(([k, v]) => [k, v[0]])) }, filtros.resultado)}</form>`;
  const soma = (f) => d.resumo.filter(f).reduce((a, x) => a + x.n, 0);
  const total = soma(() => true), ok = soma((x) => x.resultado === "gravado" || x.resultado === "atualizado"), ign = soma((x) => x.resultado === "ignorado" || x.resultado === "repetido" || x.resultado === "duplicado"), err = soma((x) => x.resultado === "erro" || x.resultado === "recusado");
  const kpi = (t, v, cls = "", sub = "") => `<div class="card k-t"><span>${t}</span><b class="${cls}">${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const ultCakto = d.ultimos.find((x) => x.origem === "cakto");
  const minutos = ultCakto ? Math.round((agora - ultCakto.ultimo) / 60000) : null;
  const saude = ultCakto ? (minutos < 60 ? `há ${minutos} min` : minutos < 1440 ? `há ${Math.round(minutos / 60)} h` : `há ${Math.round(minutos / 1440)} dia(s)`) : "nada ainda";
  const kpis = `<div class="kpis-t">${kpi("Recebidos", num(total))}${kpi("Vendas gravadas/atualizadas", num(ok), ok ? "pos" : "")}${kpi("Ignorados ou repetidos", num(ign))}${kpi("Erros e recusados", num(err), err ? "neg" : "")}${kpi("Último da Cakto", saude, "", ultCakto ? quando(ultCakto.ultimo) : "o webhook ainda não mandou nada")}</div>`;
  const pill = (r) => { const x = RESULTADOS[r] || [r, "neutro"]; return `<span class="evp ${x[1]}">${esc(x[0])}</span>`; };
  const trs = d.linhas.map((e) => `<tr><td class="esq">${quando(e.recebido_em)}</td><td class="esq">${esc(origemTxt(e.origem))}</td><td class="esq">${esc(EVENTOS[e.evento] || e.evento || "—")}<small>${esc(e.evento || "")}</small></td><td class="esq">${esc(e.produto || "—")}</td><td>${e.valor_cents ? reais(e.valor_cents) : "—"}</td><td class="esq">${pill(e.resultado)}</td><td class="esq evd">${esc(e.detalhe || "")}${e.pedido_id ? `<small>pedido ${esc(e.pedido_id)}</small>` : ""}</td></tr>`).join("");
  const tabela = `<div class="tw tela-t"><table><thead><tr><th class="esq">Quando</th><th class="esq">Origem</th><th class="esq">Evento</th><th class="esq">Produto</th><th>Valor</th><th class="esq">Resultado</th><th class="esq">Detalhe</th></tr></thead><tbody>${trs || `<tr><td colspan="7" class="vazio">Nenhum evento no período. Quando a Cakto mandar uma venda, ela aparece aqui na hora.</td></tr>`}</tbody></table></div>`;
  return `<div class="pagina"><div class="titulo"><div><h1>Eventos</h1><p class="mut">Tudo que chegou dos checkouts (webhook da Cakto e API) e o que o Batfy fez com cada um. Atualiza sozinho a cada 30 s.</p></div><div class="acoes-t"><a class="btn sec" href="">Atualizar</a></div></div>
<div class="painelc">${form}</div>${kpis}${tabela}<p class="mut nota-t">Ignorado = evento que não é venda (ex.: pedido de reembolso) ou pedido de teste. Repetido = a Cakto mandou de novo um status que não muda nada. Recuperação = checkout abandonado/Pix expirado, que vai para a recuperação.</p>
<script>setTimeout(() => { if (!document.hidden) location.reload(); }, 30000); document.addEventListener("visibilitychange", () => { if (!document.hidden) location.reload(); });</script></div>`;
}

export const CSS_EVENTOS = `
.evp{display:inline-block;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:99px;white-space:nowrap}.evp.ok{background:#16a34a2e;color:#4ade80}.evp.neutro{background:#64748b2e;color:#94a3b8}.evp.info{background:#3b82f62e;color:#93c5fd}.evp.erro{background:#ef44442b;color:#f87171}
.tela-t td.evd{max-width:420px;white-space:normal;color:var(--mut)}.tela-t td.evd small,.tela-t td.esq small{display:block;color:var(--fraco);font-size:11px;margin-top:2px}
`;
