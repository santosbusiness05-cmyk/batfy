// Resumo no layout da UTMify (Dashboard → Resumo): cartões, vendas por país, funil,
// pagamento, imposto, taxas, horário e produto. Vendas vêm do banco do rastreio; gasto, cliques e funil vêm do KV
// (monitor da Meta grava meta:<dia>; as páginas contam cont:<dia>:<etapa>).
import { diaBR, funilHtml, valoresDosContadores } from "../funil.js";
import { gastoPorDia } from "./gasto.js";
import { agruparCompras } from "./compras.js";
export { agruparCompras };

const DIA = 86400000;
const FUSO_MS = 3 * 3600 * 1000;
export const PERIODOS_RESUMO = { hoje: "Hoje", ontem: "Ontem", "7d": "Últimos 7 dias", mes: "Esse mês", mespassado: "Mês passado", "30d": "Últimos 30 dias", total: "Máximo" };
export const FONTES = { "": "Qualquer", meta: "Meta", outras: "Outras fontes", sem: "Sem origem" };
const METODOS = { pix: "Pix", cartao: "Cartão", boleto: "Boleto", paypal: "PayPal", gratuito: "Gratuito", outro: "Outro" };
const CORES = ["#1a5fe0", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#64748b"];
const PAISES = {"FJ":"Fiji","TZ":"Tanzânia","EH":"Saara Ocidental","CA":"Canadá","US":"Estados Unidos","KZ":"Cazaquistão","UZ":"Uzbequistão","PG":"Papua-Nova Guiné","ID":"Indonésia","AR":"Argentina","CL":"Chile","CD":"Congo - Kinshasa","SO":"Somália","KE":"Quênia","SD":"Sudão","TD":"Chade","HT":"Haiti","DO":"República Dominicana","SU":"Rússia","BS":"Bahamas","FK":"Ilhas Malvinas","NO":"Noruega","GL":"Groenlândia","TF":"Territórios Franceses do Sul","TP":"Timor-Leste","ZA":"África do Sul","LS":"Lesoto","MX":"México","UY":"Uruguai","BR":"Brasil","BO":"Bolívia","PE":"Peru","CO":"Colômbia","PA":"Panamá","CR":"Costa Rica","NI":"Nicarágua","HN":"Honduras","SV":"El Salvador","GT":"Guatemala","BZ":"Belize","VE":"Venezuela","GY":"Guiana","SR":"Suriname","FX":"França","EC":"Equador","PR":"Porto Rico","JM":"Jamaica","CU":"Cuba","ZW":"Zimbábue","BW":"Botsuana","NA":"Namíbia","SN":"Senegal","ML":"Mali","MR":"Mauritânia","DY":"Benin","NE":"Níger","NG":"Nigéria","CM":"Camarões","TG":"Togo","GH":"Gana","CI":"Costa do Marfim","GN":"Guiné","GW":"Guiné-Bissau","LR":"Libéria","SL":"Serra Leoa","HV":"Burquina Faso","CF":"República Centro-Africana","GA":"Gabão","GQ":"Guiné Equatorial","ZM":"Zâmbia","MW":"Malaui","MZ":"Moçambique","SZ":"Essuatíni","AO":"Angola","BI":"Burundi","IL":"Israel","LB":"Líbano","MG":"Madagascar","GM":"Gâmbia","TN":"Tunísia","DZ":"Argélia","JO":"Jordânia","AE":"Emirados Árabes Unidos","QA":"Catar","KW":"Kuwait","IQ":"Iraque","OM":"Omã","VU":"Vanuatu","KH":"Camboja","TH":"Tailândia","LA":"Laos","VN":"Vietnã","KP":"Coreia do Norte","KR":"Coreia do Sul","MN":"Mongólia","IN":"Índia","BD":"Bangladesh","BT":"Butão","NP":"Nepal","PK":"Paquistão","AF":"Afeganistão","TJ":"Tadjiquistão","KG":"Quirguistão","TM":"Turcomenistão","IR":"Irã","SY":"Síria","AM":"Armênia","SE":"Suécia","BY":"Bielorrússia","UA":"Ucrânia","PL":"Polônia","AT":"Áustria","HU":"Hungria","MD":"Moldávia","RO":"Romênia","LT":"Lituânia","LV":"Letônia","EE":"Estônia","DE":"Alemanha","BG":"Bulgária","GR":"Grécia","TR":"Turquia","AL":"Albânia","HR":"Croácia","CH":"Suíça","LU":"Luxemburgo","BE":"Bélgica","NL":"Países Baixos","PT":"Portugal","ES":"Espanha","IE":"Irlanda","NC":"Nova Caledônia","SB":"Ilhas Salomão","NZ":"Nova Zelândia","AU":"Austrália","LK":"Sri Lanka","CN":"China","TW":"Taiwan","IT":"Itália","DK":"Dinamarca","UK":"Reino Unido","IS":"Islândia","AZ":"Azerbaijão","GE":"Geórgia","PH":"Filipinas","MY":"Malásia","BN":"Brunei","SI":"Eslovênia","FI":"Finlândia","SK":"Eslováquia","CZ":"Tchéquia","ER":"Eritreia","JP":"Japão","PY":"Paraguai","YE":"Iêmen","SA":"Arábia Saudita","AQ":"Antártida","CY":"Chipre","MA":"Marrocos","EG":"Egito","LY":"Líbia","ET":"Etiópia","DJ":"Djibuti","UG":"Uganda","RW":"Ruanda","BA":"Bósnia e Herzegovina","MK":"Macedônia do Norte","YU":"Sérvia","ME":"Montenegro","XK":"Kosovo","TT":"Trinidad e Tobago","SS":"Sudão do Sul","SG":"Singapura","BH":"Barein","MT":"Malta","CV":"Cabo Verde","MU":"Maurício","HK":"Hong Kong, RAE da China","BB":"Barbados","FR":"França","PS":"Territórios palestinos","MM":"Mianmar (Birmânia)","CG":"República do Congo"}; // pt-BR, gerado com Intl (o Worker não tem nomes de países)

const reais = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n) => Number(n || 0).toLocaleString("pt-BR");
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toString().replace(".", ",")}%` : "0%");
const fmtRazao = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(2).replace(".", ","));
const razao = (a, b) => (b ? (a / b).toFixed(2).replace(".", ",") : "—");
let nomes = null;
const nomePais = (cc) => { try { nomes = nomes || new Intl.DisplayNames(["pt-BR"], { type: "region" }); return PAISES[cc] || nomes.of(cc) || cc; } catch { return PAISES[cc] || cc; } };
const bandeira = (cc) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : "🏳️");

// Dias (AAAA-MM-DD, Brasília) do período; null = desde sempre.
export function diasDoPeriodo(p, agora = Date.now()) {
  const hoje = diaBR(agora);
  const volta = (n) => Array.from({ length: n }, (_, i) => diaBR(agora - i * DIA));
  if (p === "total") return null;
  const pers = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(p || ""); // período personalizado do Resumo: "de_ate"
  if (pers) return diasEntre(pers[1], pers[2]) || [hoje];
  if (p === "ontem") return [diaBR(agora - DIA)];
  if (p === "7d") return volta(7);
  if (p === "30d") return volta(30);
  if (p === "mes") return volta(Number(hoje.slice(8, 10)));
  if (p === "mespassado") { const fim = Date.parse(`${hoje.slice(0, 8)}01T12:00:00Z`) - DIA; const n = Number(new Date(fim).toISOString().slice(8, 10)); return Array.from({ length: n }, (_, i) => new Date(fim - i * DIA).toISOString().slice(0, 10)); }
  return [hoje];
}

// Período personalizado: de/ate AAAA-MM-DD (até 400 dias), mais novo primeiro. null se inválido.
export function diasEntre(de, ate) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(de || "") || !re.test(ate || "") || de > ate) return null;
  const out = [];
  for (let t = Date.parse(`${ate}T12:00:00Z`); t >= Date.parse(`${de}T12:00:00Z`) && out.length < 400; t -= DIA) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// Início e fim [desde, ate) em ms, para buscar pedidos no banco.
export function intervaloDoPeriodo(p, agora = Date.now()) {
  return intervaloDosDias(diasDoPeriodo(p, agora));
}
export function intervaloDosDias(dias) {
  if (!dias) return { desde: 0, ate: 8.64e15 };
  const ms = (d) => Date.parse(`${d}T00:00:00Z`) + FUSO_MS;
  return { desde: ms(dias[dias.length - 1]), ate: ms(dias[0]) + DIA };
}

// Período anterior do mesmo tamanho, para comparar (14/12, ideia do RedTrack). "hoje" compara com ontem até a mesma hora.
export const ROTULO_ANTERIOR = { hoje: "ontem até esta hora", ontem: "anteontem", "7d": "7 dias anteriores", "30d": "30 dias anteriores", mes: "mesmos dias antes", mespassado: "mês anterior" };
export function periodoAnterior(p, agora = Date.now()) {
  const dias = diasDoPeriodo(p, agora);
  if (!dias) return null;
  const n = dias.length, velho = Date.parse(`${dias[n - 1]}T12:00:00Z`);
  const ant = Array.from({ length: n }, (_, i) => new Date(velho - (i + 1) * DIA).toISOString().slice(0, 10));
  const ms = (d) => Date.parse(`${d}T00:00:00Z`) + FUSO_MS;
  const desde = ms(ant[ant.length - 1]);
  const ate = p === "hoje" ? agora - DIA : ms(ant[0]) + DIA;
  return { dias: ant, desde, ate, parcial: p === "hoje", rotulo: ROTULO_ANTERIOR[p] || "período anterior" };
}
export function resumoAnterior(a, info) {
  if (!a) return null;
  const f = ["fat", "liquido", "lucro", "gasto", "vendas", "cpa", "roas", "roi", "ticket", "margem", "taxas", "imposto", "reembolsadas", "chargeback", "pendentes", "aprovacao", "arpu"];
  return { ...Object.fromEntries(f.map((k) => [k, a[k] ?? null])), rotulo: info.rotulo, semGasto: info.parcial };
}

// Meta paga: source da Meta e não marcado como orgânico (ex.: ig + organico = post, não anúncio).
const ORGANICO = /org[aâ]nic|organic|bio|perfil|stories?-org/i;
export const ehMeta = (a) => /^(fb|facebook|ig|instagram|meta|an|msg)$/i.test(String((a && a.utm_source) || "")) && !ORGANICO.test(`${(a && a.utm_campaign) || ""} ${(a && a.utm_medium) || ""}`);
const temOrigem = (a) => !!(a && (a.utm_source || a.utm_campaign));

// Teste de integração (R$ 0, "Test Integration") nunca entra nas métricas.
export const ehTeste = (p) => !!p.teste || !(p.total_cents > 0) || (p.produtos || []).some((x) => /^test(e)? (integration|integra[cç][aã]o)$/i.test(String(x.nome || "")));

export function filtrarPedidos(pedidos, { fonte = "", plataforma = "", produto = "", daConta = null } = {}) {
  return pedidos.filter((p) => {
    if (ehTeste(p)) return false;
    if (daConta && !daConta(p)) return false;
    if (plataforma && p.plataforma !== plataforma) return false;
    if (produto && !(p.produtos || []).some((x) => x.nome === produto)) return false;
    if (fonte === "meta" && !ehMeta(p.atribuicao)) return false;
    if (fonte === "outras" && (ehMeta(p.atribuicao) || !temOrigem(p.atribuicao))) return false;
    if (fonte === "sem" && temOrigem(p.atribuicao)) return false;
    return true;
  });
}

// pedidos: linhas do banco (centavos). meta: { gasto (R$), cliques, impressoes, funil }. impostoPct: 0–100.
// Máximo sem filtro: soma o faturamento informado (antes do rastreio, todas as contas) ao que veio depois.
// Gasto de antes só entra se foi informado de verdade (KV gasto:informado); sem ele, lucro/ROAS/ROI/CPA ficam "—".
// O funil conta as páginas todas (visitas, checkout, Pix): não dá para separar por produto ou plataforma,
// e venda sem anúncio não tem clique. Nesses filtros o funil some com o motivo, em vez de taxas sem nexo.
export function metaDoFiltro(g, funil, { fonte = "", plataforma = "", produto = "", conta = "" } = {}) {
  const semAnuncio = fonte === "sem" || fonte === "outras";
  const funilOculto = semAnuncio ? "venda sem anúncio não tem funil de anúncio"
    : produto || plataforma || conta ? "o funil conta todas as páginas; tire o filtro de produto, plataforma ou conta para vê-lo" : null;
  return {
    gasto: semAnuncio ? 0 : g.gasto, cliques: semAnuncio ? 0 : g.cliques || 0, impressoes: semAnuncio ? 0 : g.impressoes || 0,
    funil: funilOculto ? null : funil, info: { ...g, campanhas: undefined, semAnuncio, funilOculto },
  };
}

export function aplicarHistorico(r, { informado, depoisCents, gastoInformado, gastoDepoisCents = 0 }) {
  if (!informado) return r;
  const liquido = informado.cents + (depoisCents || 0);
  const out = { ...r, liquido, historico: { informadoCents: informado.cents, ate: informado.ate, gastoInformado: !!gastoInformado, gastoAntesCents: gastoInformado ? gastoInformado.cents : 0, gastoAprox: !!(gastoInformado && gastoInformado.aprox) } };
  if (gastoInformado) {
    out.gasto = gastoInformado.cents + gastoDepoisCents;
    out.lucro = liquido - out.gasto;
    out.roas = out.gasto ? liquido / out.gasto : null; out.roi = out.gasto ? liquido / out.gasto : null; // antes do rastreio só existe o líquido informado
    out.margem = liquido ? out.lucro / liquido : null; out.cpa = null;
  } else { out.lucro = null; out.roas = null; out.roi = null; out.margem = null; out.cpa = null; }
  return out;
}

export function montarResumo(pedidos, meta = {}, impostoPct = 0) {
  const pagos = pedidos.filter((p) => p.status === "pago");
  const compras = agruparCompras(pagos), nCompras = compras.length;
  const fat = pagos.reduce((s, p) => s + p.total_cents, 0);
  const taxas = pagos.reduce((s, p) => s + (p.taxa_cents || 0), 0);
  const imposto = Math.round((fat * (Number(impostoPct) || 0)) / 100);
  const liquido = fat - taxas - imposto;
  const gasto = Math.round((Number(meta.gasto) || 0) * 100);
  const lucro = liquido - gasto;
  const contar = (lista, chave) => lista.reduce((m, p) => { const k = chave(p); m[k] = (m[k] || 0) + 1; return m; }, {});
  const horario = Array(24).fill(0);
  for (const p of pagos) horario[new Date(p.criado_em - FUSO_MS).getUTCHours()]++;
  // Pedido com order bump: cada produto leva a parte dele do valor (pelo preço de cada item).
  const produtos = {};
  for (const p of pagos) {
    const itens = (p.produtos && p.produtos.length ? p.produtos : [{ nome: "Produto" }]);
    const pesos = itens.map((x) => Math.max(0, Number(x.precoCentavos) || 0) * Math.max(1, Number(x.quantidade) || 1));
    const soma = pesos.reduce((a, b) => a + b, 0);
    let resto = p.total_cents;
    itens.forEach((x, i) => {
      const nome = x.nome || "Produto";
      const parte = i === itens.length - 1 ? resto : Math.round(soma ? (p.total_cents * pesos[i]) / soma : p.total_cents / itens.length);
      resto -= parte;
      produtos[nome] = produtos[nome] || { nome, vendas: 0, unidades: 0, cents: 0 };
      produtos[nome].vendas++;
      produtos[nome].unidades += Math.max(1, Number(x.quantidade) || 1);
      produtos[nome].cents += parte;
    });
  }
  const reemb = pedidos.filter((p) => p.status === "reembolsado");
  const cb = pedidos.filter((p) => p.status === "chargeback");
  const pend = pedidos.filter((p) => p.status === "aguardando");
  const recus = pedidos.filter((p) => p.status === "recusado");
  const fatHora = Array(24).fill(0);
  for (const p of pagos) fatHora[new Date(p.criado_em - FUSO_MS).getUTCHours()] += p.total_cents;
  const porDia = {};
  for (const p of pagos) { const d = new Date(p.criado_em - FUSO_MS).toISOString().slice(0, 10); porDia[d] = porDia[d] || { vendas: 0, cents: 0 }; porDia[d].vendas++; porDia[d].cents += p.total_cents; }
  const agrupar = (chave) => {
    const m = {};
    for (const p of pagos) { const k = chave(p) || "(sem)"; m[k] = m[k] || { nome: k, vendas: 0, cents: 0 }; m[k].vendas++; m[k].cents += p.total_cents; }
    return Object.values(m).sort((a, b) => b.cents - a.cents);
  };
  const decididos = pagos.length + recus.length + reemb.length + cb.length;
  return {
    pendentes: pend.length, pendentesCents: pend.reduce((s, p) => s + p.total_cents, 0), recusados: recus.length,
    aprovacao: decididos ? (pagos.length + reemb.length + cb.length) / decididos : null,
    margem: liquido ? lucro / liquido : null,
    taxaReembolso: pagos.length + reemb.length ? reemb.length / (pagos.length + reemb.length) : null,
    arpu: pagos.length ? Math.round(liquido / pagos.length) : null,
    porFonte: agrupar((p) => p.atribuicao && p.atribuicao.utm_source), porSrc: agrupar((p) => p.atribuicao && p.atribuicao.src),
    porDia, fatHora, ticket: nCompras ? Math.round(fat / nCompras) : null,
    fat, taxas, imposto, liquido, gasto, lucro, vendas: nCompras, pedidosPagos: pagos.length,
    cpa: nCompras && gasto ? Math.round(gasto / nCompras) : null,
    // Fórmulas da UTMify: ROAS = Fat. Bruto ÷ gasto; ROI = Fat. Líquido ÷ gasto.
    roas: gasto ? fat / gasto : null, roi: gasto ? liquido / gasto : null,
    liquidoMeta: pagos.filter((p) => ehMeta(p.atribuicao)).reduce((s, p) => s + p.total_cents - (p.taxa_cents || 0), 0),
    vendasMeta: pagos.filter((p) => ehMeta(p.atribuicao)).length,
    gastoInfo: meta.info || null,
    chargeback: cb.length, reembolsadas: reemb.reduce((s, p) => s + p.total_cents, 0),
    pagamento: contar(compras.map((g) => g.pedidos[0]), (p) => p.metodo || "outro"),
    paises: contar(pagos, (p) => p.pais || "N/A"),
    horario, produtos: Object.values(produtos).sort((a, b) => b.cents - a.cents),
    // vendas em que a plataforma não mandou a taxa: a tela "Taxas e despesas" aplica a taxa por forma de pagamento
    semTaxaPorMetodo: pagos.filter((p) => !(p.taxa_cents > 0)).reduce((m, p) => { const k = p.metodo || "outro"; m[k] = m[k] || { n: 0, cents: 0 }; m[k].n++; m[k].cents += p.total_cents; return m; }, {}),
    funil: meta.funil ? funilDoAnuncio(meta.funil, pagos) : null,
    cliques: meta.cliques || 0, impressoes: meta.impressoes || 0,
  };
}

// Funil (Meta Ads), como na UTMify: todas as etapas só com quem veio de anúncio, para bater com "Cliques no anúncio".
// Antes as visitas contavam também orgânico/Instagram e o funil mostrava "20 cliques → 310 visitas (1550%)".
export function funilDoAnuncio(funil, pagos) {
  const a = funil.anuncio || { pessoas: 0, checkout: 0, pix: 0 };
  const vendas = pagos.filter((p) => ehMeta(p.atribuicao)).length;
  return { pessoas: a.pessoas, checkout: a.checkout, pix: a.pix, vendas, abandono: 0, pix_expirado: 0 };
}

// ---------- dados da Meta e do funil (KV) ----------
const ETAPAS = new Set(["pessoas", "checkout", "pix", "abandono", "pix_expirado"]);

async function funilDosDias(env, dias) {
  // anuncio = só quem chegou por um anúncio (contador por criativo ad|<utm_content>|etapa), mesma base dos cliques da Meta
  const funil = { pessoas: 0, checkout: 0, pix: 0, abandono: 0, pix_expirado: 0, anuncio: { pessoas: 0, checkout: 0, pix: 0 } };
  const conjunto = dias ? new Set(dias) : null;
  let cursor;
  const chaves = [];
  for (let pagina = 0; pagina < 5; pagina++) {
    const r = await env.VISITAS.list({ prefix: "cont:", cursor });
    for (const k of r.keys) {
      const [, dia, nome] = k.name.split(":");
      if (conjunto && !conjunto.has(dia)) continue;
      if (ETAPAS.has(nome)) chaves.push([nome, k]);
      else if (nome && nome.startsWith("ad|")) { const etapa = nome.split("|")[2]; if (etapa in funil.anuncio) chaves.push([`anuncio.${etapa}`, k]); }
    }
    if (r.list_complete || !r.cursor) break;
    cursor = r.cursor;
  }
  const valores = await valoresDosContadores(env, chaves.map(([, k]) => k));
  chaves.forEach(([nome], i) => {
    const n = Number(valores[i]) || 0;
    if (nome.startsWith("anuncio.")) funil.anuncio[nome.slice(8)] += n; else funil[nome] += n;
  });
  return funil;
}

// Gasto: ver gasto.js (API da Meta por campanha > monitor > UTMify). Aqui só junta os dias do período e o funil da página.
export async function dadosMetaDoPeriodo(env, p, agora = Date.now()) {
  const dias = diasDoPeriodo(p, agora);
  const [funil, porDia] = await Promise.all([funilDosDias(env, dias), gastoPorDia(env, dias)]);
  return { funil, dias: porDia };
}

// ---------- HTML ----------
const card = (titulo, corpo, cls = "") => `<div class="uc ${cls}"><div class="uc-t">${titulo}</div>${corpo}</div>`;
const kpi = (titulo, valor, cls = "") => card(titulo, `<div class="uv ${cls}">${valor}</div>`, "ukpi");

function paisesHtml(r) {
  const total = r.vendas;
  const lista = Object.entries(r.paises).filter(([cc]) => cc !== "N/A").sort((a, b) => b[1] - a[1]);
  const semPais = r.paises["N/A"] || 0;
  const linhas = lista.map(([cc, n]) => `<div class="pr"><span class="pf">${bandeira(cc)}</span><span class="pn">${nomePais(cc)}</span>
<span class="pb"><i style="width:${total ? Math.max(4, (n / total) * 100) : 0}%"></i></span><b>${num(n)}</b><small>${pct(n, total)}</small></div>`).join("");
  // planeta low-poly: public/painel-estatico/globo.js
  const dadosGlobo = JSON.stringify(lista.map(([cc, n]) => ({ cc, n }))).replace(/</g, "\\u003c").replace(/'/g, "\\u0027");
  const globo = `<canvas class="globo" data-vendas='${dadosGlobo}'></canvas>`; // o script da página liga o planeta
  return `${globo}${linhas}${semPais ? `<div class="pr pr-sem" title="Vendas em que a plataforma não mandou o país"><span class="pf">🌐</span><span class="pn">Sem país</span>
<span class="pb"><i style="width:${total ? Math.max(4, (semPais / total) * 100) : 0}%"></i></span><b>${num(semPais)}</b><small>${pct(semPais, total)}</small></div>` : ""}${linhas || semPais ? "" : `<p class="vazio">Nenhuma venda por aqui</p>`}`;
}

function rosca(r) {
  const itens = Object.entries(r.pagamento).sort((a, b) => b[1] - a[1]);
  const total = itens.reduce((s, [, n]) => s + n, 0);
  if (!total) return `<p class="vazio">Nenhuma venda por aqui</p>`;
  const C = 2 * Math.PI * 54;
  let ac = 0;
  const arcos = itens.map(([, n], i) => {
    const tam = (n / total) * C;
    const s = `<circle r="54" cx="70" cy="70" fill="none" stroke="${CORES[i % CORES.length]}" stroke-width="22" stroke-dasharray="${tam} ${C - tam}" stroke-dashoffset="${-ac}"/>`;
    ac += tam;
    return s;
  }).join("");
  const legenda = itens.map(([m, n], i) => `<div class="lg"><i style="background:${CORES[i % CORES.length]}"></i>${METODOS[m] || m}<b>${num(n)}</b><small>${pct(n, total)}</small></div>`).join("");
  return `<div class="rosca"><svg viewBox="0 0 140 140" width="150" height="150" style="transform:rotate(-90deg)">${arcos}</svg><div>${legenda}</div></div>`;
}

function horarioHtml(r) {
  const max = Math.max(1, ...r.horario);
  const w = 1000 / 24;
  const barras = r.horario.map((n, h) => {
    const alt = (n / max) * 150;
    return `<rect x="${h * w + 6}" y="${170 - alt}" width="${w - 12}" height="${alt}" rx="4" fill="#1a5fe0"><title>${h}h: ${n} venda(s)</title></rect>
${n ? `<text x="${h * w + w / 2}" y="${164 - alt}" text-anchor="middle" class="hn">${n}</text>` : ""}<text x="${h * w + w / 2}" y="192" text-anchor="middle" class="hl">${h}</text>`;
  }).join("");
  const grade = [0, 1, 2, 3].map((i) => `<line x1="0" x2="1000" y1="${20 + i * 50}" y2="${20 + i * 50}" class="hg"/>`).join("");
  return `<svg viewBox="0 0 1000 200" class="hor" preserveAspectRatio="none">${grade}${barras}</svg>`;
}

function produtosHtml(r, esc) {
  if (!r.produtos.length) return `<p class="vazio">Nenhuma venda por aqui</p>`;
  return `<table><tr><th>Produto</th><th>Vendas</th><th>Faturamento</th><th>% do total</th></tr>${r.produtos.map((p) => `<tr><td>${esc(p.nome)}</td><td>${num(p.vendas)}</td><td><b>${reais(p.cents)}</b></td><td>${pct(p.cents, r.fat)}</td></tr>`).join("")}</table>`;
}

function seletor(nome, rotulo, opcoes, atual) {
  const ops = Object.entries(opcoes).map(([v, t]) => `<option value="${v}"${v === atual ? " selected" : ""}>${t}</option>`).join("");
  return `<label class="uf"><span>${rotulo}</span><select name="${nome}" onchange="this.form.submit()">${ops}</select></label>`;
}

function barrasDia(r) {
  const dias = Object.keys(r.porDia).sort().slice(-60);
  if (!dias.length) return `<p class="vazio">Nenhuma venda por aqui</p>`;
  const max = Math.max(1, ...dias.map((d) => r.porDia[d].cents));
  const w = 1000 / dias.length;
  const barras = dias.map((d, i) => { const v = r.porDia[d], alt = (v.cents / max) * 150;
    return `<rect x="${i * w + w * 0.15}" y="${170 - alt}" width="${w * 0.7}" height="${alt}" rx="3" fill="#1a5fe0"><title>${d.slice(8)}/${d.slice(5, 7)}: ${v.vendas} venda(s), ${reais(v.cents)}</title></rect>`; }).join("");
  const rot = dias.map((d, i) => (i % Math.ceil(dias.length / 12) ? "" : `<text x="${i * w + w / 2}" y="192" text-anchor="middle" class="hl">${d.slice(8)}/${d.slice(5, 7)}</text>`)).join("");
  return `<svg viewBox="0 0 1000 200" class="hor" preserveAspectRatio="none">${barras}${rot}</svg>`;
}

function fatHoraHtml(r) {
  const max = Math.max(1, ...r.fatHora), w = 1000 / 24;
  return `<svg viewBox="0 0 1000 200" class="hor" preserveAspectRatio="none">${r.fatHora.map((c, h) => { const alt = (c / max) * 150;
    return `<rect x="${h * w + 6}" y="${170 - alt}" width="${w - 12}" height="${alt}" rx="4" fill="#22c55e"><title>${h}h: ${reais(c)}</title></rect><text x="${h * w + w / 2}" y="192" text-anchor="middle" class="hl">${h}</text>`; }).join("")}</svg>`;
}

function listaGrupo(lista, total, esc, rotulo) {
  if (!lista.length) return `<p class="vazio">Nenhuma venda por aqui</p>`;
  return `<table><tr><th>${rotulo}</th><th>Vendas</th><th>Faturamento</th><th>%</th></tr>${lista.slice(0, 30).map((x) => `<tr><td>${esc(x.nome)}</td><td>${num(x.vendas)}</td><td><b>${reais(x.cents)}</b></td><td>${pct(x.cents, total)}</td></tr>`).join("")}</table>`;
}

// Catálogo de cartões (mesmos nomes da UTMify). w = colunas (1, 2 ou 4), h = linhas de 96 px.
// "Onde foi parar o dinheiro" (14/12, ideia do Atlas): uma barra com taxas, impostos, anúncios, despesas e o que sobrou.
export function dinheiroPartes(r) {
  const base = (r.liquido || 0) + (r.taxas || 0) + (r.imposto || 0);
  const partes = [["taxas", "Taxas da plataforma", r.taxas || 0, "#f59e0b"], ["imposto", "Impostos", r.imposto || 0, "#a855f7"],
    ["gasto", "Anúncios", r.gasto || 0, "#3b82f6"], ["despesas", "Despesas", r.despesas || 0, "#64748b"], ["produto", "Custo dos produtos", r.custoProdutos || 0, "#14b8a6"]];
  const custos = partes.reduce((a, x) => a + x[2], 0);
  const lucro = r.lucro === null || r.lucro === undefined ? base - custos : r.lucro;
  if (lucro >= 0) partes.push(["lucro", "Lucro", lucro, "#22c55e"]); else partes.push(["prejuizo", "Prejuízo", -lucro, "#ef4444"]);
  const total = Math.max(base, custos) || 1;
  return { base, total, lucro, partes: partes.filter((x) => x[2] > 0).map(([id, nome, cents, cor]) => ({ id, nome, cents, cor, pct: cents / total, doBruto: base ? cents / base : null })) };
}
function dinheiroHtml(r) {
  const d = dinheiroPartes(r);
  if (!d.base) return `<p class="vazio">Sem vendas no período.</p>`;
  const barra = d.partes.map((x) => `<i style="width:${(x.pct * 100).toFixed(2)}%;background:${x.cor}" title="${x.nome}: ${reais(x.cents)}"></i>`).join("");
  const leg = d.partes.map((x) => `<li><b style="background:${x.cor}"></b><span>${x.nome}</span><em>${reais(x.cents)}</em><small>${x.doBruto === null ? "" : pct(x.cents, d.base)}</small></li>`).join("");
  const reemb = r.reembolsadas ? `<p class="mut din-n">Fora da conta: ${reais(r.reembolsadas)} reembolsados${r.chargeback ? ` e ${num(r.chargeback)} chargeback(s)` : ""}.</p>` : "";
  const hist = r.historico ? `<p class="mut din-n">No Máximo, as taxas e impostos de antes do rastreio não entram (você informou o valor já líquido).</p>` : "";
  return `<div class="din"><div class="din-t"><span>De cada <b>${reais(d.base)}</b> vendidos</span>${d.lucro < 0 ? `<span class="neg">prejuízo de ${reais(-d.lucro)}</span>` : `<span class="pos">sobraram ${reais(d.lucro)} (${pct(d.lucro, d.base)})</span>`}</div><div class="din-b">${barra}</div><ul class="din-l">${leg}</ul>${reemb}${hist}</div>`;
}

// Vendas ao vivo (14/12, ideia do Metrikfy/UTMizey): últimas vendas, atualiza sozinho e avisa quando entra uma nova.
export function vendasAoVivo(pedidos, limite = 15) {
  return pedidos.filter((p) => p.status === "pago" || p.status === "aguardando")
    .sort((a, b) => b.criado_em - a.criado_em).slice(0, limite)
    .map((p) => ({ id: `${p.plataforma}:${p.pedido_id}`, quando: p.criado_em, status: p.status, metodo: p.metodo || "outro", valor: p.total_cents,
      produto: ((p.produtos || [])[0] || {}).nome || "Produto", mais: Math.max(0, (p.produtos || []).length - 1),
      origem: (p.atribuicao && (p.atribuicao.utm_campaign || p.atribuicao.utm_source)) || "sem origem" }));
}
// 15/12: no visual da tela Pedidos da UTMify (tabela DATA · STATUS · PRODUTO · FAT. BRUTO · TIPO · UTM_CAMPAIGN, linha de total no topo).
export function aoVivoItens(lista, esc) {
  if (!lista.length) return `<tr class="aov-vazio"><td colspan="6">Nenhuma venda nos últimos 3 dias.</td></tr>`;
  const pagas = lista.filter((v) => v.status === "pago");
  const total = `<tr class="aov-tot"><td>${num(pagas.length)} ${pagas.length === 1 ? "VENDA" : "VENDAS"}</td><td></td><td></td><td>${reais(pagas.reduce((a, v) => a + (v.valor || 0), 0))}</td><td></td><td></td></tr>`;
  const quando = (t) => { const d = new Date(t - FUSO_MS).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`; };
  return total + lista.map((v) => `<tr data-id="${esc(v.id)}" class="${v.status}"><td class="aov-d">${quando(v.quando)}</td><td><span class="aov-s">${v.status === "pago" ? "Aprovada" : "Pendente"}</span></td><td class="aov-pr">${esc(v.produto)}${v.mais ? ` <em>+${v.mais}</em>` : ""}</td><td class="aov-v">${reais(v.valor)}</td><td>${esc(METODOS[v.metodo] || v.metodo)}</td><td class="aov-o">${esc(String(v.origem).split("|")[0])}</td></tr>`).join("");
}
function aoVivoHtml(r, esc) {
  const itens = aoVivoItens(r.aoVivo || [], esc);
  return `<div class="aov"><div class="aov-t"><span class="aov-p"></span><small>ao vivo · atualiza a cada 20 s</small><button type="button" class="aov-b" title="Avisar com som e notificação quando entrar venda">🔔 Avisar</button></div><div class="aov-w"><table class="aov-tab"><thead><tr><th>Data</th><th>Status</th><th>Produto</th><th>Fat. Bruto</th><th>Tipo</th><th>utm_campaign</th></tr></thead><tbody class="aov-l">${itens}</tbody></table></div></div>`;
}

export const GRUPOS = { geral: "Geral", graficos: "Gráficos Avançados", impostos: "Impostos" };
export function catalogo(r, esc) {
  const sinal = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
  const k = (titulo, valor, cls = "") => ({ titulo, grupo: "geral", w: 1, h: 1, html: `<div class="uv ${cls}">${valor}</div>` });
  const taxa = (v) => (v === null ? "—" : pct(v, 1));
  const gi = r.gastoInfo || {};
  const funil = r.funil ? funilHtml({ funil: r.funil, cliques: r.cliques, impressoes: r.impressoes })
    : `<p class="vazio">${gi.funilOculto ? `Funil oculto: ${esc(gi.funilOculto)}.` : "O funil aparece quando o script de rastreio do Batfy estiver nas suas páginas."}</p>`;
  const dataCurta = (d) => (d ? `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : "");
  const alertaGasto = gi.semCampanha > 0 ? `<em class="aviso">${reais(Math.round(gi.semCampanha * 100))} sem campanha (UTMify) ficaram de fora do filtro</em>` : "";
  const nota = (t) => (t ? `<small class="nota">${t}</small>` : "");
  const g = (titulo, html, w, h, grupo = "graficos") => ({ titulo, grupo, w, h, html });
  const h = r.historico;
  const ateH = h ? new Date(h.ate - FUSO_MS - 1).toISOString().slice(0, 10) : "";
  const faltaGasto = h && !h.gastoInformado ? "falta o gasto em anúncios de antes do rastreio"
    : ""; // sem aviso de "estimado": o gasto de antes é o informado pelo dono
  const comNota = (card, t) => (t ? { ...card, html: card.html + nota(t) } : card);
  // ▲▼ contra o período anterior. modo: bom (subir é bom), ruim (subir é ruim), neutro. depGasto: some quando o gasto de antes é do dia inteiro.
  const A = r.anterior;
  const dif = (campo, modo = "bom", depGasto = false) => {
    if (!A || (depGasto && A.semGasto)) return "";
    const a = A[campo], b = r[campo];
    if (a === null || a === undefined || b === null || b === undefined) return "";
    if (!a) return b ? `<small class="dif ${modo === "ruim" ? "neg" : modo === "bom" ? "pos" : ""}" title="vs ${A.rotulo}: 0">novo</small>` : "";
    const v = (b - a) / Math.abs(a);
    if (Math.abs(v) < 0.0005) return `<small class="dif" title="vs ${A.rotulo}">= igual</small>`;
    const cls = modo === "neutro" ? "" : (v > 0) === (modo === "bom") ? "pos" : "neg";
    return `<small class="dif ${cls}" title="vs ${A.rotulo}">${v > 0 ? "▲" : "▼"} ${(Math.abs(v) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</small>`;
  };
  const comDif = (card, d) => (d ? { ...card, html: card.html.replace(/<\/div>/, `${d}</div>`) } : card);
  return {
    fat_liquido: comDif(k("Faturamento Líquido", reais(r.liquido)), dif("liquido")),
    fat_bruto: comDif(k("Faturamento Bruto", reais(r.fat)), dif("fat")),
    lucro: comDif(comNota(k("Lucro", r.lucro === null ? "—" : reais(r.lucro), sinal(r.lucro)), faltaGasto), dif("lucro", "bom", true)),
    gasto: { ...k("Gastos com anúncios", reais(r.gasto)), html: `<div class="uv">${reais(r.gasto)}${dif("gasto", "neutro", true)}</div>${alertaGasto}` },
    roas: { ...k("ROAS", fmtRazao(r.roas)), html: `<div class="uv ${r.roas === null ? "" : sinal(r.roas - 1)}">${fmtRazao(r.roas)}${dif("roas", "bom", true)}</div>${nota(faltaGasto)}` },
    roi: comDif(comNota(k("ROI", fmtRazao(r.roi), r.roi === null ? "" : sinal(r.roi - 1)), faltaGasto), dif("roi", "bom", true)),
    cpa: comDif(k("CPA", r.cpa === null ? "—" : reais(r.cpa)), dif("cpa", "ruim", true)),
    vendas: comDif(k("Vendas aprovadas", num(r.vendas)), dif("vendas")),
    ticket: comDif(k("Ticket médio", r.ticket === null ? "—" : reais(r.ticket)), dif("ticket")),
    margem: comDif(k("Margem de Lucro", taxa(r.margem), sinal(r.margem)), dif("margem", "bom", true)),
    pendentes: k("Vendas Pendentes", `${num(r.pendentes)} <small class="mut">${reais(r.pendentesCents)}</small>`),
    aprovacao: comDif(k("Taxa de Aprovação", taxa(r.aprovacao)), dif("aprovacao")),
    reembolsadas: comDif(k("Vendas Reembolsadas", reais(r.reembolsadas)), dif("reembolsadas", "ruim")),
    chargeback: comDif(k("Chargeback", num(r.chargeback)), dif("chargeback", "ruim")),
    taxa_reembolso: k("Taxa de Reembolso", taxa(r.taxaReembolso)),
    arpu: comDif(k("ARPU", r.arpu === null ? "—" : reais(r.arpu)), dif("arpu")),
    imposto: { ...k("Imposto sobre vendas", reais(r.imposto)), grupo: "impostos" },
    taxas: { ...k("Taxas", reais(r.taxas)), grupo: "impostos" },
    ao_vivo: g("Vendas ao vivo", aoVivoHtml(r, esc), 2, 4, "geral"),
    paises: g(`Vendas por País <span class="tg">Planeta · Ranking</span>`, paisesHtml(r), 2, 7),
    funil: g("Funil de Conversão (Meta Ads)", funil, 2, 4),
    pagamento: g("Vendas por Pagamento", rosca(r), 2, 3),
    horario: g("Vendas por Horário", horarioHtml(r), 4, 3),
    fat_horario: g("Faturamento por Horário", fatHoraHtml(r), 4, 3),
    vendas_dia: g("Vendas por Dia", barrasDia(r), 4, 3),
    produto: g("Vendas por Produto", `<div class="tw">${produtosHtml(r, esc)}</div>`, 4, 3, "geral"),
    fonte: g("Vendas por Fonte", `<div class="tw">${listaGrupo(r.porFonte, r.fat, esc, "utm_source")}</div>`, 2, 3, "geral"),
    src: g("Vendas por Src", `<div class="tw">${listaGrupo(r.porSrc, r.fat, esc, "src")}</div>`, 2, 3, "geral"),
  };
}

// Layout padrão = o Resumo da UTMify.
export const LAYOUT_PADRAO = {
  // funil logo abaixo dos números (ROI etc.), não no topo
  desktop: [["fat_liquido", 1, 1], ["lucro", 1, 1], ["paises", 2, 7], ["cpa", 1, 1], ["roas", 1, 1], ["gasto", 1, 1], ["roi", 1, 1], ["funil", 2, 4], ["ao_vivo", 2, 4],
    ["chargeback", 1, 1], ["reembolsadas", 1, 1], ["imposto", 1, 1], ["taxas", 1, 1], ["pagamento", 2, 3], ["horario", 4, 3], ["produto", 4, 3]],
  mobile: [["fat_liquido", 1, 1], ["lucro", 1, 1], ["cpa", 1, 1], ["roas", 1, 1], ["gasto", 1, 1], ["roi", 1, 1], ["funil", 2, 4], ["paises", 2, 7],
    ["chargeback", 1, 1], ["reembolsadas", 1, 1], ["pagamento", 2, 4], ["imposto", 1, 1], ["taxas", 1, 1], ["horario", 2, 3], ["produto", 2, 4]],
};

// Layout salvo antes de 15/12 noite: põe o funil logo depois do ROI, uma vez (depois vale o que o dono arrumar no Editar).
export function funilAbaixoDoRoi(lista) {
  if (!Array.isArray(lista)) return lista;
  const resto = lista.filter((x) => x[0] !== "funil");
  const f = ["funil", 2, 4];
  const i = resto.findIndex((x) => x[0] === "roi");
  return i < 0 ? [f, ...resto] : [...resto.slice(0, i + 1), f, ...resto.slice(i + 1)];
}
export function limparLayout(lista, ids) {
  if (!Array.isArray(lista)) return null;
  const ok = lista.filter((x) => Array.isArray(x) && ids.includes(x[0])).slice(0, 60)
    .map(([id, w, h]) => [id, [1, 2, 4].includes(Number(w)) ? Number(w) : 1, Math.max(1, Math.min(10, Number(h) || 1))]);
  return ok.length ? ok : null;
}

// filtros = { p, fonte, plataforma, produto }; listas = { plataformas: [], produtos: [] }; layouts = { desktop, mobile }
export function htmlResumo(r, filtros, listas, esc, atualizado, layouts = LAYOUT_PADRAO, urlLayout = "", urlAoVivo = "") {
  const op = (arr) => Object.fromEntries([["", "Qualquer"], ...arr.map((x) => [esc(x), esc(x)])]);
  const pers = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(filtros.p || "");
  const datas = pers ? `<label class="uf"><span>De</span><input type="date" name="de" value="${pers[1]}" onchange="this.form.submit()"></label><label class="uf"><span>Até</span><input type="date" name="ate" value="${pers[2]}" onchange="this.form.submit()"></label>` : "";
  const filtrosHtml = `<form class="ufs" method="get">${seletor("p", "Período de Visualização", { ...PERIODOS_RESUMO, personalizado: "Personalizado" }, pers ? "personalizado" : filtros.p)}${datas}${seletor("fonte", "Fonte de Tráfego", FONTES, filtros.fonte)}
${seletor("plataforma", "Plataforma", op(listas.plataformas), filtros.plataforma)}${seletor("produto", "Produto", op(listas.produtos), filtros.produto)}${(listas.contas || []).length > 1 || filtros.conta ? seletor("conta", "Conta de anúncio", Object.fromEntries([["", "Todas"], ...(listas.contas || []).map((c) => [esc(c.id), esc(c.nome)])]), filtros.conta) : ""}</form>`;
  const cat = catalogo(r, esc);
  const modelos = Object.entries(cat).map(([id, c]) => `<template data-id="${id}" data-titulo="${esc(c.titulo.replace(/<[^>]+>/g, ""))}" data-grupo="${c.grupo}" data-w="${c.w}" data-h="${c.h}"><div class="uc-t">${c.titulo}</div><div class="uc-c">${c.html}</div></template>`).join("");
  const grupos = Object.entries(GRUPOS).map(([g, nome]) => `<div class="eg" data-grupo="${g}"><b>${nome}</b><div class="el"></div></div>`).join("");
  const json = (x) => JSON.stringify(x).replace(/</g, "\\u003c");
  return `<div class="ebar" hidden><span>✎ Você está editando esse dashboard para: <button type="button" data-disp="desktop">Computador</button><button type="button" data-disp="mobile">Celular</button></span>
<span><button type="button" class="e-rest">Restaurar padrão</button><button type="button" class="e-canc">Cancelar</button><button type="button" class="e-salv btn">Salvar</button></span></div>
<aside class="epainel" hidden><h3>Métricas Disponíveis</h3><p class="mut">Clique para adicionar. No cartão: arraste para mover, ↔ largura, ↕ altura, ✕ tirar.</p>${grupos}</aside>
<div class="uc ubar"><div class="ubar-t"><b>Resumo</b><span><small>${esc(atualizado)}</small><button type="button" class="e-abrir" title="Editar cartões">✎ Editar</button><a class="btn" href="">Atualizar</a></span></div>${filtrosHtml}</div>
<div class="grade" id="grade"></div>${modelos}
<script type="module">
const LAYOUTS = ${json(layouts)}, PADRAO = ${json(LAYOUT_PADRAO)}, URL_LAYOUT = ${json(urlLayout)};
const grade = document.getElementById("grade"), modelos = Object.fromEntries([...document.querySelectorAll("template[data-id]")].map((t) => [t.dataset.id, t]));
const disp0 = () => (innerWidth < 700 ? "mobile" : "desktop");
const ncol = () => (disp === "mobile" || innerWidth <= 1100 ? 2 : 4);
let disp = disp0(), editando = false, atual = {};
const copia = (x) => JSON.parse(JSON.stringify(x));
atual.desktop = copia(LAYOUTS.desktop || PADRAO.desktop); atual.mobile = copia(LAYOUTS.mobile || PADRAO.mobile);
let globoPronto = null;
async function ligarGlobo() {
  const c = grade.querySelector("canvas.globo"); if (!c || c.dataset.on) return; c.dataset.on = 1;
  const [dados, m] = await Promise.all([import("/painel-estatico/globo-dados.js"), import("/painel-estatico/globo.js")]);
  m.criarGlobo(c, dados, { vendas: JSON.parse(c.dataset.vendas), centro: "BR" });
}
function montar() {
  grade.innerHTML = "";
  grade.dataset.disp = disp;
  for (const [id, w, h] of atual[disp]) {
    const t = modelos[id]; if (!t) continue;
    const el = document.createElement("div");
    el.className = "uc wg" + (h === 1 && t.content.querySelector(".uc-c > .uv") ? " ukpi" : ""); el.dataset.id = id; el.style.gridColumn = "span " + Math.min(w, ncol()); el.style.gridRow = "span " + h;
    el.append(t.content.cloneNode(true));
    if (editando) {
      el.draggable = true;
      const ctl = document.createElement("div"); ctl.className = "ctl";
      ctl.innerHTML = '<button data-a="w" title="largura">↔</button><button data-a="h+" title="mais alto">↕+</button><button data-a="h-" title="mais baixo">↕−</button><button data-a="x" title="tirar">✕</button>';
      el.append(ctl);
    }
    grade.append(el);
  }
  ligarGlobo();
  if (editando) listaDisponiveis();
}
function listaDisponiveis() {
  const usados = new Set(atual[disp].map((x) => x[0]));
  for (const g of document.querySelectorAll(".eg")) {
    const el = g.querySelector(".el"); el.innerHTML = "";
    for (const [id, t] of Object.entries(modelos)) if (t.dataset.grupo === g.dataset.grupo && !usados.has(id)) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "+ " + t.dataset.titulo;
      b.onclick = () => { atual[disp].push([id, +t.dataset.w, +t.dataset.h]); montar(); grade.lastElementChild.scrollIntoView({ behavior: "smooth", block: "center" }); };
      el.append(b);
    }
  }
}
grade.addEventListener("click", (e) => {
  const b = e.target.closest(".ctl button"); if (!b) return;
  const id = b.closest(".wg").dataset.id, i = atual[disp].findIndex((x) => x[0] === id), it = atual[disp][i];
  if (b.dataset.a === "x") atual[disp].splice(i, 1);
  if (b.dataset.a === "w") it[1] = it[1] === 1 ? 2 : it[1] === 2 ? 4 : 1;
  if (b.dataset.a === "h+") it[2] = Math.min(10, it[2] + 1);
  if (b.dataset.a === "h-") it[2] = Math.max(1, it[2] - 1);
  montar();
});
let arrastado = null;
grade.addEventListener("dragstart", (e) => { arrastado = e.target.closest(".wg"); arrastado.classList.add("arr"); });
grade.addEventListener("dragend", () => { if (arrastado) arrastado.classList.remove("arr"); arrastado = null; });
grade.addEventListener("dragover", (e) => { e.preventDefault(); const alvo = e.target.closest(".wg"); if (!alvo || alvo === arrastado || !arrastado) return;
  const r = alvo.getBoundingClientRect(), depois = e.clientY > r.top + r.height / 2 || e.clientX > r.left + r.width / 2;
  alvo.parentNode.insertBefore(arrastado, depois ? alvo.nextSibling : alvo); });
grade.addEventListener("drop", (e) => { e.preventDefault(); const ordem = [...grade.children].map((x) => x.dataset.id);
  atual[disp].sort((a, b) => ordem.indexOf(a[0]) - ordem.indexOf(b[0])); montar(); });
function modo(on) {
  editando = on; document.body.classList.toggle("editando", on);
  for (const el of document.querySelectorAll(".ebar,.epainel")) el.hidden = !on;
  for (const b of document.querySelectorAll("[data-disp]")) b.classList.toggle("on", b.dataset.disp === disp);
  montar();
}
document.querySelector(".e-abrir").onclick = () => modo(true);
document.querySelector(".e-canc").onclick = () => { atual.desktop = copia(LAYOUTS.desktop || PADRAO.desktop); atual.mobile = copia(LAYOUTS.mobile || PADRAO.mobile); disp = disp0(); modo(false); };
document.querySelector(".e-rest").onclick = () => { atual[disp] = copia(PADRAO[disp]); montar(); };
for (const b of document.querySelectorAll("[data-disp]")) b.onclick = () => { disp = b.dataset.disp; modo(true); };
document.querySelector(".e-salv").onclick = async (ev) => {
  ev.target.textContent = "Salvando…";
  const r = await fetch(URL_LAYOUT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(atual) });
  ev.target.textContent = r.ok ? "Salvo ✓" : "Erro ao salvar";
  if (r.ok) { LAYOUTS.desktop = copia(atual.desktop); LAYOUTS.mobile = copia(atual.mobile); setTimeout(() => { ev.target.textContent = "Salvar"; disp = disp0(); modo(false); }, 700); }
};
let larg = disp0() + ncol(); addEventListener("resize", () => { if (editando) return; const d = disp0(); if (d + (d === "mobile" || innerWidth <= 1100 ? 2 : 4) !== larg) { disp = d; larg = d + ncol(); montar(); } });
montar();
</script>
<script type="module">
// Vendas ao vivo: busca as últimas vendas a cada 20 s; venda nova pisca, toca um som e (se permitido) manda notificação.
const URL_AO_VIVO = ${json(urlAoVivo)};
if (URL_AO_VIVO) {
  const vistos = new Set([...document.querySelectorAll("template[data-id=ao_vivo]")].flatMap((t) => [...t.content.querySelectorAll("tr[data-id]")].map((tr) => tr.dataset.id)));
  let avisar = localStorage.getItem("batfyAvisar") === "1", ctx = null, novas = 0;
  const titulo = document.title;
  const bip = () => { try { ctx = ctx || new AudioContext(); const t = ctx.currentTime; [880, 1320].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.3); o.connect(g).connect(ctx.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.32); }); } catch {} };
  const botoes = () => document.querySelectorAll(".aov-b").forEach((b) => { b.classList.toggle("on", avisar); b.textContent = avisar ? "🔔 Avisando" : "🔔 Avisar"; });
  document.addEventListener("click", async (e) => {
    if (!e.target.closest(".aov-b")) return;
    avisar = !avisar; localStorage.setItem("batfyAvisar", avisar ? "1" : "0");
    if (avisar) { bip(); if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission(); }
    botoes();
  });
  const reais = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  async function puxar() {
    try {
      const r = await fetch(URL_AO_VIVO, { cache: "no-store" }); if (!r.ok) return;
      const { html, vendas } = await r.json();
      const listas = document.querySelectorAll(".grade .aov-l"); if (!listas.length) return;
      const chegaram = vendas.filter((v) => !vistos.has(v.id));
      listas.forEach((ul) => { ul.innerHTML = html; chegaram.forEach((v) => { const li = ul.querySelector(\`tr[data-id="\${CSS.escape(v.id)}"]\`); if (li) li.classList.add("nova"); }); });
      for (const v of chegaram) {
        vistos.add(v.id);
        if (v.status !== "pago") continue;
        novas++; document.title = "(" + novas + ") 💰 " + titulo;
        if (avisar) { bip(); if ("Notification" in window && Notification.permission === "granted") new Notification("💰 Venda aprovada " + reais(v.valor), { body: v.produto + " · " + String(v.origem).split("|")[0], tag: v.id }); }
      }
    } catch {}
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { novas = 0; document.title = titulo; } });
  setTimeout(botoes, 300); setInterval(puxar, 20000);
}
</script>`;
}

export const CSS_RESUMO = `
.aov-t{display:flex;align-items:center;gap:8px;margin-bottom:8px}.aov-t small{color:var(--mut,#8b97ae);flex:1}.aov-p{width:9px;height:9px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 0 #22c55e88;animation:aovp 1.8s infinite}
@keyframes aovp{70%{box-shadow:0 0 0 8px #22c55e00}100%{box-shadow:0 0 0 0 #22c55e00}}
.aov-b{background:transparent;border:1px solid var(--bd2,#2f4066);color:var(--tx,#fff);padding:4px 10px;font-size:12px;border-radius:99px}.aov-b.on{background:#16a34a2e;border-color:#22c55e66;color:#4ade80}
.aov{display:flex;flex-direction:column;height:100%;min-height:0}.aov-w{flex:1;min-height:0;overflow:auto;border:1px solid var(--bd,#3b4253);border-radius:6px}
.aov-tab{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}.aov-tab th{position:sticky;top:0;z-index:1;background:var(--s2,#343d55);color:var(--tx,#fff);font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;text-align:left;padding:9px 12px;white-space:nowrap;border-bottom:1px solid var(--bd,#3b4253)}
.aov-tab td{padding:9px 12px;border-bottom:1px solid var(--bd,#3b4253);white-space:nowrap;color:var(--tx,#fff)}.aov-tab tbody tr:hover td{background:var(--s2,#343d55)}
.aov-tab th:nth-child(4),.aov-tab td:nth-child(4){text-align:right}.aov-d{color:var(--mut,#b4b7bd);font-variant-numeric:tabular-nums}.aov-v{font-weight:700;font-variant-numeric:tabular-nums}
.aov-pr{max-width:180px;overflow:hidden;text-overflow:ellipsis}.aov-pr em{font-style:normal;color:#93c5fd;font-size:11px}.aov-o{max-width:170px;overflow:hidden;text-overflow:ellipsis;color:var(--mut,#b4b7bd)}
.aov-tot td{font-weight:700;font-size:12px;text-transform:uppercase;background:var(--s1,#283046)}.aov-vazio td{text-align:center;color:var(--mut,#b4b7bd);padding:22px}
.aov-s{display:inline-block;padding:2px 9px;border-radius:99px;font-size:11.5px;font-weight:600;background:#28c76f1f;color:#28c76f}.aguardando .aov-s{background:#ff9f431f;color:#ff9f43}
.aov-l tr.nova td{animation:aovn 3s ease}@keyframes aovn{0%{background:#28c76f40}100%{background:transparent}}
.uv .dif{font-size:12px;font-weight:700;margin-left:8px;color:var(--mut,#8b97ae);vertical-align:middle;letter-spacing:0}.uv .dif.pos{color:#4ade80}.uv .dif.neg{color:#f87171}
.din-t{display:flex;justify-content:space-between;gap:10px;font-size:13px;color:var(--mut,#8b97ae);margin-bottom:10px;flex-wrap:wrap}.din-t b{color:var(--tx,#fff)}.din-t .pos{color:#4ade80;font-weight:700}.din-t .neg{color:#f87171;font-weight:700}
.din-b{display:flex;height:18px;border-radius:99px;overflow:hidden;background:#1c2846;gap:2px}.din-b i{display:block;height:100%;min-width:3px}
.din-l{list-style:none;padding:0;margin:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 14px}.din-l li{display:grid;grid-template-columns:10px 1fr;column-gap:8px;font-size:12.5px;align-items:center}
.din-l li b{width:10px;height:10px;border-radius:3px;grid-row:span 2}.din-l li span{color:var(--mut,#8b97ae)}.din-l li em{font-style:normal;font-weight:700;grid-column:2}.din-l li small{grid-column:2;color:var(--fraco,#5f6b85)}.din-n{font-size:12px;margin:10px 0 0}
.grade{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:96px;gap:14px;grid-auto-flow:row dense;margin-bottom:14px}
.grade[data-disp=mobile]{grid-template-columns:repeat(2,minmax(0,1fr))}
.wg{position:relative;overflow:hidden;display:flex;flex-direction:column}.wg .uc-c{flex:1;min-height:0;overflow:auto}.wg .uv small{font-size:12px;font-weight:400}
.wg .uc-t{font-size:12px}.wg .uv{font-size:clamp(17px,1.9vw,22px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wg[data-id=paises] .uc-c,.wg[data-id=funil] .uc-c{overflow:hidden}
.editando .wg{outline:1px dashed #3b6fd8;cursor:grab}.editando .wg.arr{opacity:.4}
@media(hover:hover){.ctl{opacity:0;transition:opacity .15s}.wg:hover .ctl,.wg:focus-within .ctl{opacity:1}}
.ctl{position:absolute;bottom:6px;right:6px;display:flex;gap:4px;z-index:3}.ctl button{padding:3px 7px;font-size:12px;background:#0f1524;border:1px solid #2a3550;border-radius:5px;color:#fff;cursor:pointer}.ctl button[data-a=x]{background:#5b1d22;border-color:#7f1d1d}
.ebar[hidden],.epainel[hidden]{display:none!important}
.ebar{position:sticky;top:0;z-index:20;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:#1a2f6b;border:1px solid #2f4fa8;border-radius:8px;padding:10px 14px;margin-bottom:14px}
.ebar button{padding:6px 12px;margin-left:6px;cursor:pointer}.ebar [data-disp].on{background:#1a5fe0;border-color:#1a5fe0}
.epainel{position:fixed;top:0;bottom:0;left:62px;width:270px;z-index:15;background:#0f1524;border-right:1px solid #2a3550;padding:16px;overflow:auto}
.epainel h3{margin:0 0 6px;font-size:15px}.eg{margin-top:14px}.eg b{display:block;font-size:12px;color:#8f9bb3;margin-bottom:6px}.eg .el button{display:block;width:100%;text-align:left;margin-bottom:6px;background:#1f2940;border:1px solid #2a3550;border-radius:6px;padding:8px 10px;color:#e8edf7;cursor:pointer}
.eg .el button:hover{border-color:#1a5fe0}.editando .main{margin-left:332px}
@media(max-width:1100px){.grade{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){.epainel{left:0;right:0;top:auto;bottom:58px;width:auto;height:45vh;border-right:0;border-top:1px solid #2a3550}.editando .main{margin-left:0;padding-bottom:50vh}.grade{gap:10px}}
.ubar{margin-bottom:16px}.ubar-t{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.ubar-t b{font-size:16px}.ubar-t span{display:flex;gap:12px;align-items:center;color:#8f9bb3}
.btn{background:#1a5fe0;color:#fff;text-decoration:none;padding:8px 18px;border-radius:6px;font-size:13px}
.ufs{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.uf span{display:block;font-size:11px;color:#8f9bb3;margin-bottom:5px}.uf select{width:100%}
.ugrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px}.ucol{display:flex;flex-direction:column;gap:14px}
.ukpis{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.uc{background:#1f2940;border:1px solid #2a3550;border-radius:8px;padding:16px}.uc-t{font-size:13px;color:#c9d2e3;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center}
.ukpi .uc-t{font-size:12px;margin-bottom:6px}.uv{font-size:22px;font-weight:700}.uv.pos{color:#22c55e}.uv.neg{color:#ef4444}
.tg{font-size:11px;background:#131a2b;border-radius:6px;padding:3px 10px;color:#fff}
.vazio{color:#8f9bb3;text-align:center;padding:24px 0;margin:0}
.globo{width:100%;height:340px;display:block;cursor:grab;border-radius:8px;margin-bottom:10px;background:radial-gradient(ellipse at center,#0c1630 0%,#070c1a 75%)}
.pr{display:grid;grid-template-columns:28px 1fr 2fr 40px 52px;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #2a3550}.pf{font-size:20px}
.pb{height:8px;background:#131a2b;border-radius:4px;overflow:hidden}.pb i{display:block;height:100%;background:#1a5fe0}.pr small{color:#8f9bb3;text-align:right}
.pr-sem .pn{color:var(--mut)}.pr-sem .pb i{background:var(--fraco)}.psem{margin-top:14px;background:#131a2b;border-radius:8px;padding:12px 16px;display:inline-flex;gap:14px;align-items:baseline}.psem small{color:#8f9bb3}.psem b{font-size:20px}.psem em{color:#38bdf8;font-style:normal;font-size:12px}
.rosca{display:flex;gap:24px;align-items:center;flex-wrap:wrap}.lg{display:grid;grid-template-columns:12px 90px 40px 50px;gap:8px;align-items:center;padding:4px 0}.lg i{width:12px;height:12px;border-radius:3px}.lg small{color:#8f9bb3}
.hor{width:100%;height:220px}.hg{stroke:#2a3550;stroke-width:1;vector-effect:non-scaling-stroke}.hl{fill:#8f9bb3;font-size:13px}.hn{fill:#fff;font-size:13px;font-weight:700}
.ufunil .fu-band{background:#131a2b}.ufunil .fc,.ufunil .fd{border-color:#2a3550}.ufunil .fc b{font-size:20px}
@media(min-width:2200px){.globo{height:460px}.hor{height:280px}.ufunil .fc b{font-size:26px}.uc-t{font-size:15px}.ukpi .uc-t{font-size:14px}}
@media(max-width:1100px){.ugrid{grid-template-columns:1fr}.ufs{grid-template-columns:1fr 1fr}}
@media(max-width:700px){.ufs{grid-template-columns:1fr}.ubar-t{flex-wrap:wrap;gap:8px}.ukpis{gap:10px}.uc{padding:12px}.uv{font-size:18px}
.globo{height:280px}.pr{grid-template-columns:24px 1fr 1fr 34px 44px;gap:6px;font-size:13px}.psem{display:flex}
.ufunil .fu-g{grid-template-columns:repeat(5,minmax(0,1fr))}.ufunil .fc span{font-size:10px}.ufunil .fc b{font-size:15px}.ufunil .fu-p em{font-size:11px}.ufunil .fu-band{height:110px}.ufunil .fd{font-size:9px}
.rosca{justify-content:center}.lg{grid-template-columns:12px 80px 36px 44px}.hor{height:170px}.hl,.hn{font-size:22px}.tw{overflow-x:auto}}`;
