// Gasto com anúncios por dia e por campanha.
// Fontes, por ordem de confiança (no mesmo dia nunca se somam; vale a de maior gasto, porque gasto do dia só cresce):
//   gasto-meta:<dia>   todas as campanhas das contas de anúncio, lidas na API da Meta pelo leitor-meta.js (ou mandadas em POST /painel/<t>/gasto). Sem prazo.
//   meta:<dia>         resumo do monitor da Meta (por anúncio). Expira em 60 dias.
//   gasto-utmify:<dia> gasto diário importado da UTMify (sem campanha).
// Junto vêm "anuncios" (por dia, nível de anúncio com conjunto, IC, LPV, Pix) → gasto-meta-ads:<dia>,
// e "estrutura" (status e orçamento atuais de campanhas/conjuntos/anúncios) → meta:estrutura. Usados na tela Meta Ads.
const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CORPO = 20_000_000;
const MAX_ANUNCIOS = 3000;
const MAX_DIAS = 800;
const MAX_CAMPANHAS = 500;

const numero = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

// POST /painel/<token>/gasto (o worker já conferiu o token). Corpo: { dias: { "AAAA-MM-DD": [ {conta, campanha, campanha_id, gasto, cliques, impressoes} ] } }
export async function guardarGasto(req, env) {
  const cru = await req.text();
  if (cru.length > MAX_CORPO) return Response.json({ erro: "corpo grande demais" }, { status: 413 });
  let d;
  try { d = JSON.parse(cru); } catch { return Response.json({ erro: "json inválido" }, { status: 400 }); }
  const r = await gravarGasto(env, d);
  return Response.json(r, { status: r.erro ? 400 : 200 });
}

// Grava { dias, anuncios, estrutura } (mesmo formato do POST acima e do leitor da Meta do próprio Worker).
export async function gravarGasto(env, d) {
  const dias = d && typeof d.dias === "object" && !Array.isArray(d.dias) ? Object.entries(d.dias) : null;
  if (!dias || !dias.length || dias.length > MAX_DIAS) return { erro: `mande "dias" com 1 a ${MAX_DIAS} dias` };
  const gravar = [];
  for (const [dia, lista] of dias) {
    if (!DIA_RE.test(dia) || !Array.isArray(lista) || lista.length > MAX_CAMPANHAS) return { erro: `dia inválido: ${String(dia).slice(0, 12)}` };
    const campanhas = lista.filter((c) => c && typeof c.campanha === "string").map((c) => ({
      conta: String(c.conta || "").slice(0, 60), ...(c.conta_id ? { conta_id: String(c.conta_id).slice(0, 40) } : {}), campanha: c.campanha.slice(0, 200), campanha_id: String(c.campanha_id || "").slice(0, 40),
      gasto: Math.round(numero(c.gasto) * 100) / 100, cliques: Math.round(numero(c.cliques)), impressoes: Math.round(numero(c.impressoes)),
    }));
    gravar.push([dia, campanhas]);
  }
  const recebido = Date.now();
  const txt = (v, n) => String(v || "").slice(0, n);
  const ads = [];
  if (d.anuncios && typeof d.anuncios === "object" && !Array.isArray(d.anuncios)) {
    for (const [dia, lista] of Object.entries(d.anuncios)) {
      if (!DIA_RE.test(dia) || !Array.isArray(lista) || lista.length > MAX_ANUNCIOS) continue;
      ads.push([dia, lista.filter((a) => a && typeof a === "object").map((a) => ({
        conta: txt(a.conta, 60), ...(a.conta_id ? { conta_id: txt(a.conta_id, 40) } : {}), campanha: txt(a.campanha, 200), campanha_id: txt(a.campanha_id, 40), conjunto: txt(a.conjunto, 200), conjunto_id: txt(a.conjunto_id, 40),
        anuncio: txt(a.anuncio, 200), anuncio_id: txt(a.anuncio_id, 40), gasto: Math.round(numero(a.gasto) * 100) / 100,
        cliques: Math.round(numero(a.cliques)), impressoes: Math.round(numero(a.impressoes)), ic: Math.round(numero(a.ic)), lpv: Math.round(numero(a.lpv)),
        pix: Math.round(numero(a.pix)), compras_meta: Math.round(numero(a.compras_meta)),
      }))]);
    }
  }
  const est = d.estrutura && typeof d.estrutura === "object" ? limparEstrutura(d.estrutura, txt) : null;
  await Promise.all([
    ...gravar.map(([dia, campanhas]) => env.VISITAS.put(`gasto-meta:${dia}`, JSON.stringify({ campanhas, recebido }))),
    ...ads.map(([dia, anuncios]) => env.VISITAS.put(`gasto-meta-ads:${dia}`, JSON.stringify({ anuncios, recebido }))),
    ...(est ? [env.VISITAS.put("meta:estrutura", JSON.stringify({ ...est, recebido }))] : []),
  ]);
  return { ok: true, dias: gravar.length, diasAnuncios: ads.length, estrutura: !!est };
}

const STATUS_META = new Set(["ACTIVE", "PAUSED", "DELETED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "DISAPPROVED", "PENDING_REVIEW", "PREAPPROVED", "PENDING_BILLING_INFO"]);
function limparEstrutura(e, txt) {
  const lista = (x) => (Array.isArray(x) ? x.slice(0, 5000).filter((y) => y && typeof y === "object") : []);
  const st = (v) => (STATUS_META.has(v) ? v : "OUTRO");
  const orc = (o) => (o && (o.tipo === "diario" || o.tipo === "total") && Number.isFinite(Number(o.cents)) ? { tipo: o.tipo, cents: Math.round(Number(o.cents)) } : null);
  return {
    contas: lista(e.contas).map((c) => ({ id: txt(c.id, 40), nome: txt(c.nome, 60) })),
    campanhas: lista(e.campanhas).map((c) => ({ id: txt(c.id, 40), conta: txt(c.conta, 60), ...(c.conta_id ? { conta_id: txt(c.conta_id, 40) } : {}), nome: txt(c.nome, 200), status: st(c.status), efetivo: st(c.efetivo), orcamento: orc(c.orcamento), objetivo: txt(c.objetivo, 40) })),
    conjuntos: lista(e.conjuntos).map((c) => ({ id: txt(c.id, 40), campanha_id: txt(c.campanha_id, 40), conta: txt(c.conta, 60), ...(c.conta_id ? { conta_id: txt(c.conta_id, 40) } : {}), nome: txt(c.nome, 200), status: st(c.status), efetivo: st(c.efetivo), orcamento: orc(c.orcamento) })),
    anuncios: lista(e.anuncios).map((c) => ({ ...(typeof c.img === "string" && /^https:\/\//.test(c.img) ? { img: c.img.slice(0, 1500) } : {}), id: txt(c.id, 40), conjunto_id: txt(c.conjunto_id, 40), campanha_id: txt(c.campanha_id, 40), conta: txt(c.conta, 60), ...(c.conta_id ? { conta_id: txt(c.conta_id, 40) } : {}), nome: txt(c.nome, 200), status: st(c.status), efetivo: st(c.efetivo) })),
  };
}

// Anúncios por dia (gasto-meta-ads:<dia>) dos dias pedidos; null = todos os guardados.
export async function anunciosPorDia(env, dias) {
  const lista = dias || (await listarDias(env, ["gasto-meta-ads:"]));
  const vals = await Promise.all(lista.map((d) => env.VISITAS.get(`gasto-meta-ads:${d}`, "json")));
  return lista.map((dia, i) => ({ dia, anuncios: (vals[i] && vals[i].anuncios) || null, recebido: vals[i] && vals[i].recebido }));
}

async function listarDias(env, prefixos) {
  const dias = new Set();
  for (const prefixo of prefixos) {
    let cursor;
    for (let pagina = 0; pagina < 10; pagina++) {
      const r = await env.VISITAS.list({ prefix: prefixo, cursor });
      for (const k of r.keys) { const d = k.name.slice(prefixo.length); if (DIA_RE.test(d)) dias.add(d); }
      if (r.list_complete || !r.cursor) break;
      cursor = r.cursor;
    }
  }
  return [...dias].sort();
}

const somaCampanhas = (lista, k) => lista.reduce((s, c) => s + (Number(c[k]) || 0), 0);

// Monitor: anúncios → campanhas.
function campanhasDoMonitor(m) {
  const por = {};
  for (const a of m.anuncios || []) {
    const nome = String(a.campanha || "(sem campanha)");
    por[nome] = por[nome] || { conta: "", campanha: nome, campanha_id: "", gasto: 0, cliques: 0, impressoes: 0 };
    por[nome].gasto += Number(a.gasto) || 0; por[nome].cliques += Number(a.cliques) || 0; por[nome].impressoes += Number(a.impressoes) || 0;
  }
  const lista = Object.values(por);
  const resto = Math.round((Number(m.gasto) - somaCampanhas(lista, "gasto")) * 100) / 100; // anúncios fora da lista do dia
  if (resto > 0.01) lista.push({ conta: "", campanha: "(outros anúncios)", campanha_id: "", gasto: resto, cliques: 0, impressoes: 0 });
  return lista;
}

// Um dia: { dia, fonte, campanhas (null = sem detalhe), gasto, cliques, impressoes, recebido }
export function escolherFonteDoDia(dia, { api, monitor, utmify }) {
  const opcoes = [];
  if (api && Array.isArray(api.campanhas)) opcoes.push({ fonte: "api", campanhas: api.campanhas, recebido: api.recebido });
  if (monitor && Number(monitor.gasto) > 0) opcoes.push({ fonte: "monitor", campanhas: campanhasDoMonitor(monitor), recebido: monitor.recebido });
  if (utmify && Number(utmify.gasto) > 0) opcoes.push({ fonte: "utmify", campanhas: null, gasto: Number(utmify.gasto), cliques: Number(utmify.cliques) || 0, impressoes: Number(utmify.impressoes) || 0 });
  const total = (o) => (o.campanhas ? somaCampanhas(o.campanhas, "gasto") : o.gasto);
  // Fonte com campanha (API ou monitor) sempre vence a UTMify (que soma ~2% e não diz a campanha).
  // Entre API e monitor vale a de mais gasto (gasto do dia só cresce); empate fica com a API.
  const comCampanha = opcoes.filter((o) => o.campanhas);
  const melhor = (comCampanha.length ? comCampanha : opcoes).reduce((a, o) => (!a || total(o) > total(a) + 0.009 ? o : a), null);
  if (!melhor) return { dia, fonte: null, campanhas: [], gasto: 0, cliques: 0, impressoes: 0 };
  return {
    dia, fonte: melhor.fonte, campanhas: melhor.campanhas, recebido: melhor.recebido,
    gasto: Math.round(total(melhor) * 100) / 100,
    cliques: melhor.campanhas ? somaCampanhas(melhor.campanhas, "cliques") : melhor.cliques,
    impressoes: melhor.campanhas ? somaCampanhas(melhor.campanhas, "impressoes") : melhor.impressoes,
  };
}

// dias: lista AAAA-MM-DD ou null (= todos os dias que têm gasto guardado).
export async function gastoPorDia(env, dias) {
  const lista = dias || (await listarDias(env, ["gasto-meta:", "meta:", "gasto-utmify:"]));
  return Promise.all(lista.map(async (dia) => {
    const [api, monitor, utmify] = await Promise.all([
      env.VISITAS.get(`gasto-meta:${dia}`, "json"), env.VISITAS.get(`meta:${dia}`, "json"), env.VISITAS.get(`gasto-utmify:${dia}`, "json"),
    ]);
    return escolherFonteDoDia(dia, { api, monitor, utmify });
  }));
}

// ---------- campanha → produto ----------
const PALAVRAS_FRACAS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "com", "para", "the"]);
export function palavras(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !PALAVRAS_FRACAS.has(w));
}
export const nomeCampanhaDaUtm = (utm) => String(utm || "").split("|")[0].trim().toLowerCase();

// A campanha é do produto se uma venda do produto veio dela (utm_campaign) ou se o nome dela traz o nome do produto.
export function campanhaEhDoProduto(campanha, produto, campanhasVendidas = new Set()) {
  if (!produto) return true;
  if (campanhasVendidas.has(String(campanha).trim().toLowerCase())) return true;
  const p = palavras(produto), c = palavras(campanha);
  if (!p.length) return false;
  if (p.every((w) => c.includes(w))) return true;
  const junto = p.join(""), cj = c.join("");
  return junto.length >= 5 && cj.includes(junto);
}

// Soma o gasto dos dias, só das campanhas do produto (se houver filtro). Dias sem campanha (UTMify) não entram com filtro de produto.
// Contas de anúncio vistas nos dias (para o filtro do Resumo) e as campanhas de uma conta (id e nome).
export function contasDosDias(diasLista) {
  const m = new Map();
  for (const d of diasLista || []) for (const c of d.campanhas || []) if (c.conta_id) m.set(String(c.conta_id), c.conta || String(c.conta_id));
  return [...m].map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));
}
export function campanhasDaConta(diasLista, conta) {
  const ids = new Set(), nomes = new Set();
  for (const d of diasLista || []) for (const c of d.campanhas || []) if (String(c.conta_id) === String(conta)) { if (c.campanha_id) ids.add(String(c.campanha_id)); if (c.campanha) nomes.add(String(c.campanha).trim().toLowerCase()); }
  return { ids, nomes };
}
// Venda é da conta se a utm_campaign ("Nome|id") traz o id ou o nome de uma campanha dela.
export function vendaEhDaConta(p, cc) {
  const u = String((p.atribuicao && p.atribuicao.utm_campaign) || "");
  const id = (u.split("|")[1] || "").trim();
  return (id && cc.ids.has(id)) || cc.nomes.has(nomeCampanhaDaUtm(u));
}

export function somarGasto(diasLista, { produto = "", pedidosDoProduto = [], conta = "" } = {}) {
  const vendidas = new Set(pedidosDoProduto.map((p) => nomeCampanhaDaUtm(p.atribuicao && p.atribuicao.utm_campaign)).filter(Boolean));
  const r = { gasto: 0, cliques: 0, impressoes: 0, dias: 0, primeiroDia: null, ultimoDia: null, semCampanha: 0, diasSemCampanha: 0, fontes: {}, campanhas: {} };
  for (const d of diasLista) {
    if (!d.fonte) continue;
    let g = 0, cl = 0, im = 0;
    if (d.campanhas) {
      for (const c of d.campanhas) {
        if (!campanhaEhDoProduto(c.campanha, produto, vendidas)) continue;
        if (conta && String(c.conta_id) !== String(conta)) continue;
        g += c.gasto; cl += c.cliques; im += c.impressoes;
        const k = c.campanha; r.campanhas[k] = r.campanhas[k] || { campanha: k, conta: c.conta, gasto: 0, cliques: 0 };
        r.campanhas[k].gasto += c.gasto; r.campanhas[k].cliques += c.cliques;
      }
    } else if (produto || conta) {
      r.semCampanha += d.gasto; r.diasSemCampanha++;
      continue;
    } else { g = d.gasto; cl = d.cliques; im = d.impressoes; }
    if (g <= 0) continue;
    r.gasto += g; r.cliques += cl; r.impressoes += im; r.dias++;
    r.fontes[d.fonte] = (r.fontes[d.fonte] || 0) + 1;
    if (!r.primeiroDia || d.dia < r.primeiroDia) r.primeiroDia = d.dia;
    if (!r.ultimoDia || d.dia > r.ultimoDia) r.ultimoDia = d.dia;
  }
  r.gasto = Math.round(r.gasto * 100) / 100;
  r.semCampanha = Math.round(r.semCampanha * 100) / 100;
  r.recebido = diasLista.map((d) => d.recebido).filter(Boolean).sort().pop() || null;
  return r;
}
