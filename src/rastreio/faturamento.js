// Barra de faturamento no topo (como a de "Prêmios" da UTMify): total acumulado até a próxima meta (10K, 100K, 1M, 10M…).
// Só leitura no painel. Valor fica em KV faturamento:informado.
// Total = faturamento informado pelo dono até uma data (o que veio antes do rastreio, de todas as plataformas)
//       + vendas pagas (líquido) gravadas no banco depois dessa data. Sem valor informado = tudo o que está no banco.
import { banco } from "./objeto.js";

const CHAVE = "faturamento:informado";
const DIA = 86400000;
const FUSO_MS = 3 * 3600 * 1000;
const METAS = [10_000_00, 100_000_00, 1_000_000_00, 10_000_000_00, 100_000_000_00];

// "498.312,45" | "498312.45" | "498k" | "R$ 498.312" → centavos (ou null)
export function lerValor(txt) {
  let s = String(txt || "").trim().toLowerCase().replace(/r\$|\s/g, "");
  if (!s) return null;
  let mult = 1;
  if (/[km]$/.test(s)) { mult = s.endsWith("k") ? 1e3 : 1e6; s = s.slice(0, -1); }
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s) * mult;
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) : null;
}

// fim do dia (Brasília) de AAAA-MM-DD, em ms
export const fimDoDia = (dia) => Date.parse(`${dia}T00:00:00Z`) + FUSO_MS + DIA;

export function curto(cents) {
  const v = cents / 100;
  const f = (n, suf) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}${suf}`;
  if (v >= 1e6) return f(Math.floor(v / 1e5) / 10, "M");
  if (v >= 1e3) return f(Math.floor(v / 1e2) / 10, "K");
  return `R$ ${Math.floor(v)}`;
}
const metaCurta = (cents) => { const v = cents / 100; return v >= 1e6 ? `R$ ${v / 1e6}M` : `R$ ${v / 1e3}K`; };

export function montarBarra({ informado, depois }) {
  const total = (informado ? informado.cents : 0) + (depois || 0);
  const meta = METAS.find((m) => m > total) || METAS[METAS.length - 1];
  return { total, meta, pct: Math.min(100, (total / meta) * 100), informado, depois: depois || 0 };
}

export async function dadosBarra(env) {
  const informado = await env.VISITAS.get(CHAVE, "json");
  const depois = await banco(env, "faturamento-desde", { desde: informado ? informado.ate : 0 });
  return montarBarra({ informado, depois: Number(depois) || 0 });
}

export function htmlBarra(b, base, esc) {
  const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dia = (ms) => new Date(ms - FUSO_MS - 1).toISOString().slice(0, 10);
  const titulo = b.informado
    ? `${reais(b.informado.cents)} informado por você até ${dia(b.informado.ate).split("-").reverse().join("/")} + ${reais(b.depois)} em vendas pagas registradas depois`
    : `${reais(b.total)} em vendas pagas registradas no rastreio.`;
  // divisão por conta (quando o valor informado veio por partes); "aprox." = valor que não veio de print/relatório
  const lista = (b.informado && Array.isArray(b.informado.partes)) ? b.informado.partes : [];
  const partes = lista.length ? `<ul class="fbar-p">${lista.map((x) => `<li><span>${esc(x.nome)}</span><b>${reais(x.cents)}</b></li>`).join("")}<li class="t"><span>Vendas registradas depois</span><b>${reais(b.depois)}</b></li></ul>` : "";
  return `<div class="fbar"><button type="button" class="fbar-b" title="${esc(titulo)}" aria-expanded="false" onclick="const f=this.nextElementSibling;f.hidden=!f.hidden;this.setAttribute('aria-expanded',!f.hidden)">
<span>Faturamento</span><i><b style="width:${b.pct.toFixed(1)}%"></b></i><em>${curto(b.total)} / ${metaCurta(b.meta)}</em></button>
<div class="fbar-f" hidden><b>Faturamento total</b><p class="mut">${esc(titulo)}</p>${partes}</div></div>`;
}

export const CSS_BARRA = `
.fbar{position:relative}.fbar-b{background:none!important;border:0!important;padding:4px 6px!important;min-height:0!important;display:flex;align-items:center;gap:10px;color:var(--tx)!important;font-weight:600}
.fbar-b span{font-size:12px;color:#7fb0ff}.fbar-b i{width:150px;height:6px;border-radius:99px;background:var(--s3);overflow:hidden;display:block}
.fbar-b i b{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#3b82f6,#60a5fa)}.fbar-b em{font-style:normal;font-size:12.5px;color:var(--tx);font-variant-numeric:tabular-nums}
.fbar-f{position:absolute;right:0;top:calc(100% + 8px);z-index:40;width:330px;background:var(--s1);border:1px solid var(--bd2);border-radius:var(--r);padding:14px;display:flex;flex-direction:column;gap:10px;box-shadow:0 18px 40px #0008}
.fbar-f[hidden]{display:none}.fbar-p{list-style:none;margin:0;padding:8px 0;border-top:1px solid var(--bd);border-bottom:1px solid var(--bd);display:flex;flex-direction:column;gap:5px;font-size:12.5px}
.fbar-p li{display:flex;justify-content:space-between;gap:10px}.fbar-p li span{color:var(--mut)}.fbar-p li.t{border-top:1px dashed var(--bd);padding-top:5px}.fbar-f p{margin:0;font-size:12px}.fbar-f label{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--mut)}.fbar-a{display:flex;gap:8px;flex-wrap:wrap}
@media(max-width:700px){.fbar-b i{width:80px}.fbar-b span{display:none}.fbar-f{width:min(330px,92vw)}}
`;
