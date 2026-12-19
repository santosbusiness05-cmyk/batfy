// Pedido de checkout num formato só nosso (substituto da UTMify, ver RASTREIO-PLANO.md).
// Toda entrada de venda (API no formato da UTMify, webhook da Cakto, TMB, Kiwify, Hotmart, PerfectPay, Ticto)
// vira este objeto antes de tocar no banco. Dinheiro sempre em centavos inteiros + moeda.
//
// PedidoNormalizado = {
//   plataforma, pedidoId, status: "aguardando"|"pago"|"recusado"|"reembolsado"|"chargeback",
//   metodo: "cartao"|"boleto"|"pix"|"paypal"|"gratuito"|"outro",
//   criadoEm: Date, aprovadoEm: Date|null, reembolsadoEm: Date|null,
//   moeda, totalCentavos, taxaCentavos|null, comissaoCentavos|null,
//   cliente: { nome, email, telefone, documento, pais, ip } (null quando falta),
//   produtos: [{ id, nome, planoId, planoNome, quantidade, precoCentavos }],
//   rastreio: { utm_source?, utm_medium?, utm_campaign?, utm_content?, utm_term?, src?, sck? },
//   teste: boolean
// }

export const CHAVES_DE_RASTREIO = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "src", "sck"];

const TAMANHO_MAXIMO = 200;
const MACRO_VAZIA = /^\{.*\}$/; // {{campaign.name}}, {ad_id}: macro de anúncio que não foi preenchida

// Só as chaves conhecidas, aparadas. Vazio, macro não preenchida e texto > 200 somem:
// gravar "{{adset.name}}" como nome de conjunto faria o painel inventar um conjunto.
export function normalizarRastreio(entrada) {
  if (!entrada || typeof entrada !== "object") return {};
  const saida = {};
  for (const chave of CHAVES_DE_RASTREIO) {
    const valor = entrada[chave];
    if (typeof valor !== "string") continue;
    const limpo = valor.trim();
    if (!limpo || limpo.length > TAMANHO_MAXIMO || MACRO_VAZIA.test(limpo)) continue;
    saida[chave] = limpo;
  }
  return saida;
}

export function normalizarEmail(valor) {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim().toLowerCase();
  return limpo.includes("@") ? limpo : null;
}

export function textoOuNulo(valor) {
  if (typeof valor !== "string" && typeof valor !== "number") return null;
  const limpo = String(valor).trim();
  return limpo ? limpo : null;
}

// Só dígitos; 55 na frente quando é número brasileiro de 10/11 dígitos.
// TEM de bater com o hash do script do navegador (/r/v1.js), senão o casamento falha calado.
export function telefoneParaHash(telefone) {
  if (!telefone) return null;
  const digitos = String(telefone).replace(/\D/g, "");
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if (/^55\d{10,11}$/.test(digitos)) return digitos;
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
}

export async function sha256(texto) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
