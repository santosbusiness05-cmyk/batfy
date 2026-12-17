// Webhook da Cakto → PedidoNormalizado. Campos usados são os vistos em produção neste Worker
// (webhookCakto/enviarConversao em worker.js): data.id, amount/baseAmount (reais), customer{name,email,phone}
// ou customerName/customerEmail/customerCellphone, product{id,name}, utm_*, sck, callback, createdAt.
// A assinatura (HMAC) continua sendo checada por webhookValido() no worker.js, antes de chegar aqui.
// Devolve { tipo: "pedido", pedido } | { tipo: "ignorar", motivo } | { tipo: "invalido", erros }.
import { normalizarEmail, normalizarRastreio, textoOuNulo } from "./pedido.js";

const STATUS_DO_EVENTO = {
  purchase_approved: "pago",
  purchase_refused: "recusado",
  refund: "reembolsado", // refund_requested NÃO é reembolso (só pedido)
  chargeback: "chargeback",
  pix_gerado: "aguardando",
  boleto_gerado: "aguardando",
};
const METODO_DO_EVENTO = { pix_gerado: "pix", boleto_gerado: "boleto" };
const METODO_DA_CAKTO = { pix: "pix", boleto: "boleto", credit_card: "cartao", card: "cartao", picpay: "outro" };

function primeiroPedido(data) {
  const d = Array.isArray(data) ? data[0] : data;
  return d && typeof d === "object" ? d : null;
}

function centavos(d) {
  for (const campo of ["amount", "baseAmount"]) {
    const bruto = d[campo];
    const valor = typeof bruto === "string" ? Number(bruto.replace(",", ".")) : bruto;
    if (typeof valor === "number" && Number.isFinite(valor) && valor > 0) return Math.round(valor * 100);
  }
  return null;
}

function data(texto, reserva) {
  const t = typeof texto === "string" ? Date.parse(texto) : NaN;
  return Number.isFinite(t) ? new Date(t) : reserva;
}

export function lerWebhookCakto(corpo, agora = new Date()) {
  const evento = corpo && corpo.event;
  const status = STATUS_DO_EVENTO[evento];
  if (!status) return { tipo: "ignorar", motivo: `evento ${evento || "?"} não é pedido` };
  const d = primeiroPedido(corpo.data);
  const id = d && textoOuNulo(d.id);
  const total = d && centavos(d);
  if (!d || !id || total === null) return { tipo: "invalido", erros: [{ campo: "data", mensagem: "sem id ou sem valor" }] };

  const c = d.customer && typeof d.customer === "object" ? d.customer : {};
  const produto = d.product && typeof d.product === "object" ? d.product : {};
  const metodoBruto = typeof d.paymentMethod === "string" ? d.paymentMethod.toLowerCase() : "";
  const rastreio = normalizarRastreio(d);
  // Páginas antigas deste Worker mandam o vid no `callback`: vira o elo, igual ao sck do script novo.
  if (!rastreio.sck && typeof d.callback === "string" && d.callback.trim()) rastreio.sck = d.callback.trim().slice(0, 200);

  return {
    tipo: "pedido",
    pedido: {
      plataforma: "Cakto",
      pedidoId: id,
      status,
      metodo: METODO_DO_EVENTO[evento] || METODO_DA_CAKTO[metodoBruto] || "outro",
      criadoEm: data(d.createdAt, agora),
      aprovadoEm: status === "pago" ? data(d.paidAt, agora) : null,
      reembolsadoEm: status === "reembolsado" || status === "chargeback" ? agora : null,
      moeda: "BRL",
      totalCentavos: total,
      taxaCentavos: null,
      comissaoCentavos: null,
      cliente: {
        nome: textoOuNulo(c.name) || textoOuNulo(d.customerName),
        email: normalizarEmail(c.email) || normalizarEmail(d.customerEmail),
        telefone: textoOuNulo(c.phone) || textoOuNulo(d.customerCellphone),
        documento: null,
        pais: "BR",
        ip: null,
      },
      produtos: [{
        id: textoOuNulo(produto.id) || textoOuNulo(d.productId) || "desconhecido",
        nome: textoOuNulo(produto.name) || "Produto",
        planoId: textoOuNulo(d.offer && d.offer.id) || null,
        planoNome: textoOuNulo(d.offer && d.offer.name) || null,
        quantidade: 1,
        precoCentavos: total,
      }],
      rastreio,
      teste: false,
    },
  };
}
