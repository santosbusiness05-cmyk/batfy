// Funil do dia (pessoas reais → checkout → Pix → venda) e filtro de robôs.
// Robôs (rede da Meta que revisa anúncios, crawlers, curl): veem a página e o checkout normalmente,
// mas não mandam evento ao pixel nem gravam visita/contador (env.ROBO, ver worker.js).
// Contadores no KV: cont:<AAAA-MM-DD>:<nome> (dia de Brasília). Números da Meta chegam do leitor-meta.js
// por POST /painel/<token>/meta e ficam em meta:<AAAA-MM-DD>.

const META_ASN = 32934; // rede da Meta (Facebook/Instagram): robôs de revisão e checagem de link
const UA_ROBO = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|curl\/|wget|python|go-http|headlesschrome|lighthouse/i;
const TTL_CONTADOR_S = 60 * 60 * 24 * 60;
const FUSO_BR_MS = 3 * 60 * 60 * 1000;

// Robô (rede da Meta, crawler): o script de rastreio não grava visita nem contador para ele.
export function ehRobo(req) {
  const asn = Number(req.cf && req.cf.asn);
  if (asn === META_ASN) return true;
  const ua = req.headers.get("user-agent") || "";
  return !ua || UA_ROBO.test(ua);
}

export const diaBR = (agora = Date.now()) => new Date(agora - FUSO_BR_MS).toISOString().slice(0, 10);

// Soma 1 nos contadores do dia. Ler-somar-gravar não é atômico: com o volume da landing, a perda é desprezível.
// Nome do criativo (utm_content) como parte da chave do contador: sem ":" e curto.
export const chaveAd = (utm) => (utm ? `ad|${String(utm).replace(/[:|]/g, "_").slice(0, 80)}` : null);

export async function contar(env, ...nomes) {
  if (env.ROBO) return;
  const dia = diaBR();
  await Promise.all(nomes.filter(Boolean).map(async (nome) => {
    const k = `cont:${dia}:${nome}`;
    const atual = Number(await env.VISITAS.get(k)) || 0;
    // metadata.n: o Resumo lê o número direto da listagem, sem uma leitura por chave (limite de 1000 por requisição)
    await env.VISITAS.put(k, String(atual + 1), { expirationTtl: TTL_CONTADOR_S, metadata: { n: atual + 1 } });
  }));
}

// Valor de cada chave listada: pelo metadata (contadores novos) ou, nos antigos, uma leitura,
// no máximo 800 por vez, para nunca passar do limite da Cloudflare.
export async function valoresDosContadores(env, chaves) {
  let leituras = 0;
  return Promise.all(chaves.map(async (k) => {
    if (k.metadata && Number.isFinite(k.metadata.n)) return k.metadata.n;
    if (++leituras > 800) return 0;
    return Number(await env.VISITAS.get(k.name)) || 0;
  }));
}


// ---------- HTML do painel (estilo Utmify: números, funil, criativos) ----------
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toString().replace(".", ",")}%` : "—");
const reais = (n) => `R$ ${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n) => Number(n || 0).toLocaleString("pt-BR");

// Funil estilo Utmify: faixa que afina de etapa em etapa, % que passou da anterior e quantos saíram.
const ALTURA_SVG = 200, LARGURA_SVG = 1000, ALT_MIN = 14, ALT_MAX = 176;

function etapasDoFunil(d) {
  const f = d.funil;
  const etapas = [
    { nome: "Cliques no anúncio", n: d.cliques || 0 },
    { nome: "Visitas na página", n: d.lpv || f.pessoas || 0 },
    { nome: "Checkout iniciado", n: f.checkout || 0 },
    { nome: "Pix gerado", n: f.pix || 0 },
    { nome: "Vendas aprovadas", n: f.vendas || 0 },
  ];
  return etapas.map((e, i) => {
    if (!i) return { ...e, taxa: e.n ? 1 : null, saiu: 0 };
    // venda no cartão não passa pelo Pix: aí a venda é medida contra o checkout
    const peloCheckout = i === 4 && e.n > etapas[3].n;
    const base = peloCheckout ? etapas[2].n : etapas[i - 1].n;
    return { ...e, taxa: base ? e.n / base : null, saiu: Math.max(0, base - e.n), peloCheckout };
  });
}

function faixaSvg(etapas) {
  const max = Math.max(1, ...etapas.map((e) => e.n));
  const alt = (n) => ALT_MIN + (ALT_MAX - ALT_MIN) * (Math.log10(1 + n) / Math.log10(1 + max));
  const w = LARGURA_SVG / etapas.length, meio = ALTURA_SVG / 2;
  const pts = etapas.map((e, i) => ({ x: w * i + w / 2, h: alt(e.n) / 2 }));
  const borda = (sinal) => pts.slice(1).reduce((p, b, i) => {
    const a = pts[i];
    return `${p} C${a.x + w / 2},${meio + sinal * a.h} ${b.x - w / 2},${meio + sinal * b.h} ${b.x},${meio + sinal * b.h}`;
  }, `M0,${meio + sinal * pts[0].h} L${pts[0].x},${meio + sinal * pts[0].h}`) + ` L${LARGURA_SVG},${meio + sinal * pts[pts.length - 1].h}`;
  const topo = borda(-1);
  const fundo = `${topo} ${inverter(pts, w, meio)} Z`;
  const divisas = etapas.slice(1).map((_, i) => `<line x1="${w * (i + 1)}" y1="0" x2="${w * (i + 1)}" y2="${ALTURA_SVG}"/>`).join("");
  return `<svg viewBox="0 0 ${LARGURA_SVG} ${ALTURA_SVG}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fg" x1="0" x2="1"><stop offset="0" stop-color="#1f6feb"/><stop offset=".55" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs><g class="div">${divisas}</g><path d="${fundo}" fill="url(#fg)"/></svg>`;
}

// Borda de baixo, da direita para a esquerda, para fechar a faixa.
function inverter(pts, w, meio) {
  const ult = pts[pts.length - 1];
  const volta = pts.slice(0, -1).reverse().reduce((p, b, i) => {
    const a = pts[pts.length - 1 - i];
    return `${p} C${a.x - w / 2},${meio + a.h} ${b.x + w / 2},${meio + b.h} ${b.x},${meio + b.h}`;
  }, `L${LARGURA_SVG},${meio + ult.h} L${ult.x},${meio + ult.h}`);
  return `${volta} L0,${meio + pts[0].h}`;
}

export function funilHtml(d) {
  const etapas = etapasDoFunil(d);
  const piorI = etapas.reduce((pi, e, i) => (i && e.taxa !== null && (pi < 0 || e.taxa < etapas[pi].taxa) ? i : pi), -1);
  const f = d.funil;
  const extra = { 2: f.abandono ? `${num(f.abandono)} preencheram e abandonaram` : "", 3: f.pix_expirado ? `${num(f.pix_expirado)} Pix expiraram` : "" };
  const cols = etapas.map((e) => `<div class="fc"><span>${e.nome}</span><b>${num(e.n)}</b></div>`).join("");
  const pcts = etapas.map((e) => `<em>${e.taxa === null ? "—" : pct(e.taxa, 1)}</em>`).join("");
  const saidas = etapas.map((e, i) => {
    const tag = i === piorI && e.saiu ? '<i class="pior">maior perda</i>' : "";
    const saiu = i && e.saiu ? `<strong>−${num(e.saiu)}</strong> saíram${e.peloCheckout ? " (do checkout)" : ""}` : i ? "&nbsp;" : "início";
    return `<div class="fd">${saiu}${tag}${extra[i] ? `<small>${extra[i]}</small>` : ""}</div>`;
  }).join("");
  const imp = `<p class="mut fu-imp">Impressões ${num(d.impressoes)} · CTR ${pct(d.cliques || 0, d.impressoes || 0)} · % = quanto passou da etapa anterior</p>`;
  return `<div class="fu"><div class="fu-g">${cols}</div><div class="fu-band">${faixaSvg(etapas)}<div class="fu-g fu-p">${pcts}</div></div><div class="fu-g">${saidas}</div>${imp}</div>`;
}

export const CSS_PAINEL = `*{box-sizing:border-box}body{background:#0b0f14;color:#e6edf3;font:14px/1.4 Inter,system-ui,sans-serif;margin:0;padding:20px}
.wrap{max-width:1180px;margin:auto}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
h1{font-size:20px;margin:0}.mut{color:#8b98a5}.per a{color:#8b98a5;text-decoration:none;padding:6px 14px;border:1px solid #243040;border-radius:8px;margin-left:6px}.per a.on{background:#1f6feb;border-color:#1f6feb;color:#fff}
.kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-bottom:14px}.k{background:#121a23;border:1px solid #1e2a38;border-radius:12px;padding:14px}
.k span{color:#8b98a5;font-size:12px;display:block}.k b{font-size:22px;display:block;margin-top:4px}.k small{color:#8b98a5}.pos{color:#3fb950}.neg{color:#f85149}
.card{background:#121a23;border:1px solid #1e2a38;border-radius:12px;padding:16px;margin-bottom:14px}.card h2{font-size:14px;margin:0 0 12px;color:#c9d4df}
.fu-g{display:grid;grid-template-columns:repeat(5,1fr)}.fc{padding:0 12px 14px;text-align:center}
.fc span{color:#8b98a5;font-size:11px;letter-spacing:.03em;text-transform:uppercase;display:block}.fc b{font-size:26px;font-weight:800;display:block;margin-top:3px;color:#eef3f8}
.fu-band{position:relative;height:148px;margin:2px 0 2px;background:linear-gradient(180deg,rgba(124,92,246,.07),rgba(236,72,153,.045));border:0;border-radius:16px;overflow:hidden}
.fu-band svg{position:absolute;inset:0;width:100%;height:100%}.fu-band .div line{stroke:rgba(255,255,255,.05);stroke-width:1;vector-effect:non-scaling-stroke}
.fu-band:after{content:"";position:absolute;inset:0;border-radius:16px;box-shadow:inset 0 0 44px rgba(3,6,12,.4);pointer-events:none}
.fu-p{position:absolute;inset:0;align-items:center}.fu-p em{font-style:normal;font-weight:800;font-size:17px;text-align:center;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.65)}
.fd{padding:12px 12px 0;text-align:center;color:#8b98a5;font-size:12px}.fd strong{color:#f85149;font-size:15px}.fd small{display:block;color:#d29922;margin-top:3px}
.pior{display:inline-block;font-style:normal;background:#3d1416;color:#f85149;border-radius:6px;padding:1px 6px;margin-left:6px;font-size:11px}.fu-imp{font-size:12px;margin:12px 0 0}
.tw{overflow-x:auto}table{border-collapse:collapse;width:100%}th{color:#8b98a5;font-weight:500;font-size:12px;text-align:left;padding:8px;border-bottom:1px solid #1e2a38;white-space:nowrap}
td{padding:8px;border-bottom:1px solid #18222e;white-space:nowrap;vertical-align:middle}tr.off td{opacity:.55}.cria{font-weight:700;color:#58a6ff}
.prev img,.sem{width:52px;height:52px;border-radius:8px;object-fit:cover;display:block;background:#0f1620}.nome small{display:block;color:#8b98a5;font-size:11px}
.tag{display:inline-block;font-size:11px;border-radius:6px;padding:1px 6px;margin-top:3px}.tag.neg{background:#3d1416;color:#f85149}.tag.pos{background:#12301a;color:#3fb950}
.rod{color:#8b98a5;font-size:12px;display:flex;gap:18px;flex-wrap:wrap}
@media(max-width:800px){.kpis{grid-template-columns:repeat(2,1fr)}.fc,.fd{padding-left:5px;padding-right:5px}.fc span{font-size:10px}.fc b{font-size:17px}.fu-p em{font-size:13px}.fu-band{height:130px}.fd{font-size:10px}.fd strong{font-size:12px}.pior{margin:3px 0 0}}`;
