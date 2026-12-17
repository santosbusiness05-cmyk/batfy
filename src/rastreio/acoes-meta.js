// Ações na Meta pelo painel (14/12), como na UTMify: ligar/pausar campanha, conjunto ou anúncio e mudar orçamento.
// POST /painel/<t>/meta/acao  JSON { tipo: "status"|"orcamento", nivel: "campanhas"|"conjuntos"|"anuncios", id, valor, validar? }
//  - só mexe em objetos que estão na estrutura lida da Meta (meta:estrutura): nada de id arbitrário;
//  - orçamento só onde já existe orçamento (campanha CBO ou conjunto ABO), mesmo tipo (diário/total);
//  - validar=true usa execution_options=["validate_only"] da Meta (testa sem mudar nada);
//  - cada ação fica no histórico meta:acoes (últimas 500) e a estrutura guardada é atualizada na hora.
// Token: segredo META_ADS_TOKEN do Worker (o mesmo token que o leitor usa; para pausar/orçar precisa de ads_management).
const GRAPH = "https://graph.facebook.com/v25.0";
const LISTA = { campanhas: "campanhas", conjuntos: "conjuntos", anuncios: "anuncios" };
export const ORC_MIN = 500; // R$ 5,00
export const ORC_MAX = 10_000_000; // R$ 100 mil

export function validarAcao(d, est) {
  if (!d || typeof d !== "object") return "corpo inválido";
  const lista = LISTA[d.nivel];
  if (!lista) return "nível inválido";
  if (!/^\d{6,30}$/.test(String(d.id || ""))) return "id inválido";
  const obj = ((est && est[lista]) || []).find((x) => x.id === String(d.id));
  if (!obj) return "esse item não está na lista lida da Meta (atualize a página)";
  if (d.tipo === "status") {
    if (d.valor !== "ACTIVE" && d.valor !== "PAUSED") return "status inválido";
    return { obj, campos: { status: d.valor } };
  }
  if (d.tipo === "orcamento") {
    if (lista === "anuncios") return "anúncio não tem orçamento";
    if (!obj.orcamento) return lista === "campanhas" ? "o orçamento dessa campanha fica nos conjuntos (ABO)" : "o orçamento desse conjunto fica na campanha (CBO)";
    const cents = Math.round(Number(d.valor));
    if (!Number.isFinite(cents) || cents < ORC_MIN || cents > ORC_MAX) return "orçamento fora do limite (R$ 5 a R$ 100 mil)";
    return { obj, campos: { [obj.orcamento.tipo === "diario" ? "daily_budget" : "lifetime_budget"]: String(cents) } };
  }
  return "tipo inválido";
}

export async function acaoMeta(req, env, url, util = {}) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== url.host) return Response.json({ erro: "origem inválida" }, { status: 403 });
  if (!env.META_ADS_TOKEN) return Response.json({ erro: "a Meta não está conectada (Integrações → Anúncios)" }, { status: 503 });
  let d;
  try { d = await req.json(); } catch { return Response.json({ erro: "json inválido" }, { status: 400 }); }
  const r = await executarAcao(env, d, util);
  if (r.erro) return Response.json({ erro: r.erro }, { status: r.status || 400 });
  return Response.json(r);
}

// Usada pelo painel. Devolve { ok, ... } ou { erro, status }.
export async function executarAcao(env, d, util = {}, origem = "painel") {
  if (!env.META_ADS_TOKEN) return { erro: "a Meta não está conectada (Integrações → Anúncios)", status: 503 };
  const est = await env.VISITAS.get("meta:estrutura", "json");
  const v = validarAcao(d, est);
  if (typeof v === "string") return { erro: v, status: 400 };
  const token = (env.META_TOKEN_POR_CONTA && v.obj.conta_id && env.META_TOKEN_POR_CONTA[String(v.obj.conta_id)]) || env.META_ADS_TOKEN;
  const corpo = new URLSearchParams({ ...v.campos, access_token: token });
  if (d.validar) corpo.set("execution_options", '["validate_only"]');
  const busca = util.fetch || fetch;
  const r = await busca(`${GRAPH}/${v.obj.id}`, { method: "POST", body: corpo });
  const resp = await r.json().catch(() => ({}));
  if (!r.ok || resp.error) {
    const msg = (resp.error && (resp.error.error_user_msg || resp.error.message)) || `Meta respondeu ${r.status}`;
    return { erro: `A Meta recusou: ${msg}`, status: 502 };
  }
  if (!d.validar) {
    const antes = d.tipo === "status" ? v.obj.status : v.obj.orcamento && v.obj.orcamento.cents;
    if (d.tipo === "status") { v.obj.status = d.valor; v.obj.efetivo = d.valor === "PAUSED" ? "PAUSED" : "ACTIVE"; } else v.obj.orcamento = { ...v.obj.orcamento, cents: Math.round(Number(d.valor)) };
    const hist = (await env.VISITAS.get("meta:acoes", "json")) || [];
    hist.unshift({ quando: Date.now(), tipo: d.tipo, nivel: d.nivel, id: v.obj.id, nome: v.obj.nome, conta: v.obj.conta, origem, antes, depois: d.tipo === "status" ? d.valor : Math.round(Number(d.valor)) });
    await Promise.all([env.VISITAS.put("meta:estrutura", JSON.stringify(est)), env.VISITAS.put("meta:acoes", JSON.stringify(hist.slice(0, 500)))]);
  }
  return { ok: true, validado: !!d.validar, obj: { id: v.obj.id, status: v.obj.status, efetivo: v.obj.efetivo, orcamento: v.obj.orcamento } };
}
