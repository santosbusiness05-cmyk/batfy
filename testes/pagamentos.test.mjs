import { test } from "node:test";
import assert from "node:assert/strict";
import { rotaPagamentos } from "../src/pagamentos/rotas.js";

const env = {
  PAGAMENTOS_MODO: "teste",
  PAGAMENTOS_API_KEY: "chave-teste",
  PAGAMENTOS_WEBHOOK_SECRET: "segredo-teste",
};

const chamar = (metodo, caminho, corpo, headers = {}) =>
  rotaPagamentos(
    new Request("https://exemplo.test" + caminho, {
      method: metodo,
      headers: { "content-type": "application/json", "x-api-key": "chave-teste", ...headers },
      body: corpo ? JSON.stringify(corpo) : undefined,
    }),
    env,
    new URL("https://exemplo.test" + caminho),
  );

async function criarPedido(headers = {}) {
  const res = await chamar("POST", "/api/pagamentos/pedidos",
    { produto: "produto-teste", valorCentavos: 1, cliente: { nome: "Teste", email: "teste@exemplo.com" } }, headers);
  assert.equal(res.status, 201);
  return (await res.json()).pedido;
}

test("desligado sem modo teste responde 404", async () => {
  const res = await rotaPagamentos(
    new Request("https://exemplo.test/api/pagamentos/pedidos", { method: "POST" }),
    {}, new URL("https://exemplo.test/api/pagamentos/pedidos"));
  assert.equal(res.status, 404);
});

test("valor vem do catálogo, nunca do navegador", async () => {
  const pedido = await criarPedido();
  assert.equal(pedido.valorCentavos, 1990);
  assert.equal(pedido.estado, "criado");
});

test("idempotência não duplica pedido", async () => {
  const a = await criarPedido({ "idempotency-key": "chave-unica-1" });
  const res = await chamar("POST", "/api/pagamentos/pedidos",
    { produto: "produto-teste", cliente: { email: "teste@exemplo.com" } },
    { "idempotency-key": "chave-unica-1" });
  const b = (await res.json()).pedido;
  assert.equal(a.id, b.id);
});

test("sem chave de API não cria pedido", async () => {
  const res = await chamar("POST", "/api/pagamentos/pedidos",
    { produto: "produto-teste", cliente: { email: "teste@exemplo.com" } },
    { "x-api-key": "errada" });
  assert.equal(res.status, 401);
});

test("pix de teste e confirmação só pelo webhook assinado", async () => {
  const pedido = await criarPedido();
  const pix = await chamar("POST", `/api/pagamentos/pedidos/${pedido.id}/pix`, {});
  assert.equal((await pix.json()).pedido.estado, "aguardando_pagamento");

  const semAssinatura = await chamar("POST", "/api/pagamentos/webhooks/provedor",
    { tipo: "pago", pedidoId: pedido.id, valorCentavos: 1990 });
  assert.equal(semAssinatura.status, 401);

  const valorErrado = await chamar("POST", "/api/pagamentos/webhooks/provedor",
    { tipo: "pago", pedidoId: pedido.id, valorCentavos: 1 },
    { "x-webhook-secret": "segredo-teste" });
  assert.equal(valorErrado.status, 400);

  const pago = await chamar("POST", "/api/pagamentos/webhooks/provedor",
    { tipo: "pago", pedidoId: pedido.id, valorCentavos: 1990 },
    { "x-webhook-secret": "segredo-teste" });
  assert.equal((await pago.json()).pedido.estado, "pago");

  // Evento repetido não repete efeito.
  const repetido = await chamar("POST", "/api/pagamentos/webhooks/provedor",
    { tipo: "pago", pedidoId: pedido.id, valorCentavos: 1990 },
    { "x-webhook-secret": "segredo-teste" });
  const pedidoFinal = (await repetido.json()).pedido;
  assert.equal(pedidoFinal.eventos.filter((e) => e.tipo === "pago").length, 1);
});

test("cartão de teste aprovado aguarda confirmação; recusado recusa", async () => {
  const a = await criarPedido();
  const aprovado = await chamar("POST", `/api/pagamentos/pedidos/${a.id}/cartao`, { token: "tok_teste_aprovado" });
  assert.equal((await aprovado.json()).pedido.estado, "aguardando_pagamento");

  const b = await criarPedido();
  const recusado = await chamar("POST", `/api/pagamentos/pedidos/${b.id}/cartao`, { token: "tok_teste_recusado" });
  assert.equal(recusado.status, 402);
});

test("reembolso só de pedido pago", async () => {
  const pedido = await criarPedido();
  const cedo = await chamar("POST", `/api/pagamentos/pedidos/${pedido.id}/reembolso`, {});
  assert.equal(cedo.status, 409);
});
