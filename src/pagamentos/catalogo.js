// Catálogo interno da API privada de pagamentos.
// Preço mora aqui, no servidor. A página manda só o código do produto;
// qualquer valor vindo do navegador é ignorado.
//
// Produto de teste: existe só para o modo teste. Antes de produção,
// cadastrar aqui as ofertas reais com preço em centavos.
export const CATALOGO = {
  "produto-teste": { nome: "Produto de teste", valorCentavos: 1990 },
};

export function produtoDoCatalogo(codigo) {
  return CATALOGO[String(codigo || "")] || null;
}
