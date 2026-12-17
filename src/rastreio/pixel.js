import { salvarPixelDoForm } from "./conexao-meta.js";
// Configuração do Pixel (Integrações → Pixel), igual à da UTMify: quais eventos o script manda, as regras que
// detectam "Adicionar ao carrinho" e "Iniciar checkout", e como a Compra vai (pendentes, IP).
// Fica no KV "pixel:config". O script /r/v1.js leva a parte do navegador embutida (sem pedir nada a mais).

export const PADRAO = {
  eventos: { pageview: true, lead: true, addtocart: false, ic: true },
  navegador: false, // também dispara o pixel no navegador (só se a página ainda NÃO tiver o pixel da Meta)
  regras: { addtocart: [], ic: [], icAuto: true, icPalavras: false }, // [{ tipo: "texto" | "css" | "url", valor }]; icAuto: links de checkout conhecidos; icPalavras: botões "comprar", "garantir"...
  compra: { pendentes: false, ip: "visita", valor: "" }, // ip: "visita" (o da visita casada) | "nenhum"; valor: "" (variável RASTREIO_VALOR_DA_COMPRA) | "total" | "comissao"
};
const TIPOS = new Set(["texto", "css", "url"]);
const NOMES_META = { pageview: "PageView", lead: "Lead", addtocart: "AddToCart", ic: "InitiateCheckout" };
export const EVENTO_META = (e) => NOMES_META[e === "checkout" ? "ic" : e];

function regrasLimpas(lista) {
  return (Array.isArray(lista) ? lista : []).slice(0, 20)
    .filter((r) => r && TIPOS.has(r.tipo) && typeof r.valor === "string" && r.valor.trim())
    .map((r) => ({ tipo: r.tipo, valor: r.valor.trim().slice(0, 120) }));
}

export function limparConfig(c = {}) {
  const e = c.eventos || {};
  return {
    eventos: Object.fromEntries(Object.keys(PADRAO.eventos).map((k) => [k, typeof e[k] === "boolean" ? e[k] : PADRAO.eventos[k]])),
    navegador: c.navegador === true,
    regras: { addtocart: regrasLimpas(c.regras && c.regras.addtocart), ic: regrasLimpas(c.regras && c.regras.ic),
      icAuto: !(c.regras && c.regras.icAuto === false), icPalavras: !!(c.regras && c.regras.icPalavras === true) },
    compra: { pendentes: !!(c.compra && c.compra.pendentes), ip: c.compra && c.compra.ip === "nenhum" ? "nenhum" : "visita",
      valor: c.compra && ["total", "comissao"].includes(c.compra.valor) ? c.compra.valor : "" },
  };
}

export async function lerConfig(env) {
  const c = await env.VISITAS.get("pixel:config", "json").catch(() => null);
  return limparConfig(c || PADRAO);
}

// Texto da tela ("texto: Comprar agora" por linha) ⇄ lista de regras.
export function regrasDoTexto(t) {
  return regrasLimpas(String(t || "").split(/\r?\n/).map((l) => {
    const m = l.match(/^\s*(texto|css|url)\s*:\s*(.+)$/i);
    return m ? { tipo: m[1].toLowerCase(), valor: m[2] } : null;
  }));
}
export const textoDasRegras = (lista) => (lista || []).map((r) => `${r.tipo}: ${r.valor}`).join("\n");

// POST /painel/<t>/pixel (formulário da aba Pixel).
export async function salvarConfig(req, env, url, base, util = {}) {
  const origem = req.headers.get("origin");
  if (origem && (origem === "null" || new URL(origem).host !== url.host)) return new Response("origem inválida", { status: 403 });
  const f = await req.formData();
  const liga = (k) => f.get(k) === "1";
  // Regras em linhas (tipo + valor, como na UTMify) ou no formato antigo de texto ("texto: Comprar").
  const linhas = (pre, texto) => (f.has(`${pre}_tipo`) ? f.getAll(`${pre}_tipo`).map((tipo, i) => ({ tipo: String(tipo), valor: String(f.getAll(`${pre}_valor`)[i] || "") })) : regrasDoTexto(f.get(texto)));
  const cfg = limparConfig({
    eventos: { pageview: liga("pageview"), lead: liga("lead"), addtocart: liga("addtocart"), ic: liga("ic") },
    navegador: liga("navegador"),
    regras: { addtocart: linhas("atc", "regras_addtocart"), ic: linhas("icr", "regras_ic"), icAuto: f.has("ic_auto") ? liga("ic_auto") : true, icPalavras: liga("ic_palavras") },
    compra: { pendentes: liga("pendentes"), ip: String(f.get("ip") || "visita"), valor: String(f.get("valor") || "") },
  });
  const erroPixel = await salvarPixelDoForm(f, env, util.fetch || fetch);
  if (erroPixel) return new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=pixel&meta_erro=${encodeURIComponent(erroPixel.slice(0, 160))}` } });
  await env.VISITAS.put("pixel:config", JSON.stringify(cfg));
  if ((req.headers.get("accept") || "").includes("application/json")) return Response.json({ ok: true, config: cfg });
  return new Response(null, { status: 303, headers: { location: `${base}/entradas?aba=pixel&ok=1` } });
}
