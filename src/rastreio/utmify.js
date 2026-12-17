// Entrada de vendas no MESMO formato da API pública da UTMify
// (docs.utmify.com.br, "Envio de Vendas": POST /api-credentials/orders, header x-api-token).
// Por que copiar o contrato: Cakto, TMB, Pipedream e dezenas de gateways já sabem mandar este JSON;
// aceitar o mesmo corpo faz a troca custar só a URL e o token.
// Mais tolerante que a UTMify: não recusa pedido com mais de 7 dias (o teto de 7 dias é só da CAPI).
import { normalizarEmail, normalizarRastreio, textoOuNulo } from "./pedido.js";

const STATUS = { waiting_payment: "aguardando", paid: "pago", refused: "recusado", refunded: "reembolsado", chargedback: "chargeback" };
const METODOS = { credit_card: "cartao", boleto: "boleto", pix: "pix", paypal: "paypal", free_price: "gratuito", unknown: "outro" }; // unknown: a própria UTMify usa
const MOEDAS = new Set(["BRL", "USD", "EUR", "GBP", "ARS", "CAD", "COP", "MXN", "PYG", "CLP", "PEN", "PLN"]);
const DATA_UTC = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

// "YYYY-MM-DD HH:MM:SS" em UTC → Date. Data impossível (31/02) não passa.
export function dataUtc(texto) {
  const m = typeof texto === "string" ? DATA_UTC.exec(texto) : null;
  if (!m) return null;
  const [ano, mes, dia, hora, minuto, segundo] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia, hora, minuto, segundo));
  return d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? d : null;
}

const ehTexto = (v, min = 1, max = 200) => typeof v === "string" && v.trim().length >= min && v.length <= max;
const ehCentavos = (v) => Number.isInteger(v) && v >= 0;
const opcionalTexto = (v) => v === undefined || v === null || (typeof v === "string" && v.length <= 500);

// Devolve { ok: true, pedido } ou { ok: false, erros: [{ campo, mensagem }] } — um erro por campo de topo.
export function lerPedidoUtmify(corpo) {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { ok: false, erros: [{ campo: "corpo", mensagem: "esperado um objeto JSON" }] };
  const erros = [];
  const erro = (campo, mensagem) => erros.push({ campo, mensagem });

  if (!ehTexto(corpo.orderId)) erro("orderId", "texto obrigatório (até 200)");
  if (!ehTexto(corpo.platform)) erro("platform", "texto obrigatório (até 200)");
  if (!(corpo.paymentMethod in METODOS)) erro("paymentMethod", `um de: ${Object.keys(METODOS).join(", ")}`);
  if (!(corpo.status in STATUS)) erro("status", `um de: ${Object.keys(STATUS).join(", ")}`);
  if (!dataUtc(corpo.createdAt)) erro("createdAt", "use YYYY-MM-DD HH:MM:SS (UTC)");
  for (const campo of ["approvedDate", "refundedAt"]) {
    if (corpo[campo] !== undefined && corpo[campo] !== null && !dataUtc(corpo[campo])) erro(campo, "use YYYY-MM-DD HH:MM:SS (UTC) ou null");
  }
  const c = corpo.customer;
  if (!c || typeof c !== "object" || typeof c.name !== "string" || typeof c.email !== "string" || !opcionalTexto(c.phone) || !opcionalTexto(c.document) ||
      (c.country !== undefined && !(typeof c.country === "string" && c.country.length === 2))) {
    erro("customer", "name e email texto; phone/document texto ou null; country com 2 letras");
  }
  const produtos = corpo.products;
  const produtoValido = (p) => p && typeof p === "object" && ehTexto(p.id) && ehTexto(p.name, 1, 300) && opcionalTexto(p.planId) && opcionalTexto(p.planName) &&
    Number.isInteger(p.quantity) && p.quantity > 0 && ehCentavos(p.priceInCents);
  if (!Array.isArray(produtos) || produtos.length < 1 || produtos.length > 100 || !produtos.every(produtoValido)) {
    erro("products", "lista de 1 a 100 produtos com id, name, quantity e priceInCents inteiros");
  }
  const t = corpo.trackingParameters;
  if (t !== undefined && t !== null && (typeof t !== "object" || Array.isArray(t))) erro("trackingParameters", "objeto");
  const k = corpo.commission;
  if (!k || typeof k !== "object" || !ehCentavos(k.totalPriceInCents) || !ehCentavos(k.gatewayFeeInCents) || !ehCentavos(k.userCommissionInCents) ||
      (k.currency !== undefined && !MOEDAS.has(k.currency))) {
    erro("commission", "totalPriceInCents, gatewayFeeInCents e userCommissionInCents em centavos inteiros; currency opcional");
  }
  if (corpo.isTest !== undefined && typeof corpo.isTest !== "boolean") erro("isTest", "true ou false");
  if (erros.length) return { ok: false, erros };

  return {
    ok: true,
    pedido: {
      plataforma: corpo.platform.trim(),
      pedidoId: corpo.orderId.trim(),
      status: STATUS[corpo.status],
      metodo: METODOS[corpo.paymentMethod],
      criadoEm: dataUtc(corpo.createdAt),
      aprovadoEm: corpo.approvedDate ? dataUtc(corpo.approvedDate) : null,
      reembolsadoEm: corpo.refundedAt ? dataUtc(corpo.refundedAt) : null,
      moeda: k.currency || "BRL",
      totalCentavos: k.totalPriceInCents,
      taxaCentavos: k.gatewayFeeInCents,
      comissaoCentavos: k.userCommissionInCents,
      cliente: {
        nome: textoOuNulo(c.name),
        email: normalizarEmail(c.email),
        telefone: textoOuNulo(c.phone),
        documento: textoOuNulo(c.document),
        pais: c.country ? c.country.toUpperCase() : null,
        ip: textoOuNulo(c.ip),
      },
      produtos: produtos.map((p) => ({
        id: p.id.trim(), nome: p.name.trim(), planoId: textoOuNulo(p.planId), planoNome: textoOuNulo(p.planName),
        quantidade: p.quantity, precoCentavos: p.priceInCents,
      })),
      rastreio: normalizarRastreio(t),
      teste: corpo.isTest === true,
    },
  };
}
