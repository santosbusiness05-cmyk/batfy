// O Purchase que vai à Meta pela API de Conversões, montado de um pedido. Puro (sem rede).
// Melhor que o da UTMify: user_data completo em hash + fbp/fbc/IP/UA da VISITA; external_id = hash do
// lead id (o mesmo dos eventos do site); UTMs no custom_data ("devolver as UTMs ao pixel");
// event_id estável por pedido (webhook repetido não duplica). Reembolso/chargeback não viram evento.
import { sha256, telefoneParaHash } from "./pedido.js";

const UTMS_PARA_A_META = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_adset", "utm_ad", "utm_placement"];

const reais = (centavos) => Math.round(centavos) / 100;
const hashNormal = (t) => sha256(String(t).trim().toLowerCase());

export function eventIdDaCompra(pedido) {
  return `compra:${pedido.plataforma.trim().toLowerCase()}:${pedido.pedidoId}`;
}

function nomeESobrenome(nome) {
  const partes = String(nome || "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return { fn: null, ln: null };
  return { fn: partes[0], ln: partes.length > 1 ? partes[partes.length - 1] : null };
}

// visitante = { leadId, fbp, fbc, ip, userAgent, urlDeEntrada } | null ; valor = "total" | "comissao"
// pendente: true manda também a venda "aguardando" (Pix/boleto gerado), com o mesmo event_id da aprovação.
// ip: "visita" (padrão) | "nenhum" (aba Pixel → IP mandado à Meta).
export async function montarCompra({ pedido, visitante, utms = {}, valor = "total", pendente = false, ip: modoIp = "visita" }) {
  if (pedido.status !== "pago" && !(pendente && pedido.status === "aguardando")) return null;
  const quando = pedido.aprovadoEm || pedido.criadoEm;
  const user = {};
  if (pedido.cliente.email) user.em = [await hashNormal(pedido.cliente.email)];
  const telefone = telefoneParaHash(pedido.cliente.telefone);
  if (telefone) user.ph = [await sha256(telefone)];
  const { fn, ln } = nomeESobrenome(pedido.cliente.nome);
  if (fn) user.fn = [await hashNormal(fn)];
  if (ln) user.ln = [await hashNormal(ln)];
  if (pedido.cliente.pais) user.country = [await hashNormal(pedido.cliente.pais)];
  if (visitante) {
    user.external_id = [await sha256(visitante.leadId)];
    if (visitante.fbp) user.fbp = visitante.fbp;
    if (visitante.fbc) user.fbc = visitante.fbc;
  }
  const ip = modoIp === "nenhum" ? null : (visitante && visitante.ip) || pedido.cliente.ip;
  if (ip) user.client_ip_address = ip;
  if (visitante && visitante.userAgent) user.client_user_agent = visitante.userAgent;

  const centavos = valor === "comissao" && pedido.comissaoCentavos !== null ? pedido.comissaoCentavos : pedido.totalCentavos;
  const custom = { value: reais(centavos), currency: pedido.moeda, order_id: pedido.pedidoId };
  if (pedido.produtos.length) {
    custom.content_type = "product";
    custom.content_ids = pedido.produtos.map((p) => p.id);
    custom.contents = pedido.produtos.map((p) => ({ id: p.id, quantity: p.quantidade, item_price: reais(p.precoCentavos) }));
    custom.num_items = pedido.produtos.reduce((soma, p) => soma + p.quantidade, 0);
  }
  for (const chave of UTMS_PARA_A_META) if (utms[chave]) custom[chave] = utms[chave];

  const evento = {
    event_name: "Purchase",
    event_time: Math.floor(quando.getTime() / 1000),
    event_id: eventIdDaCompra(pedido),
    // "website" exige client_user_agent e event_source_url (a Meta recusa sem eles); faltou um, vai como evento do sistema.
    action_source: user.client_user_agent && visitante && visitante.urlDeEntrada ? "website" : "system_generated",
    user_data: user,
    custom_data: custom,
  };
  if (evento.action_source === "website") evento.event_source_url = visitante.urlDeEntrada;
  return evento;
}
