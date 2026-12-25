// API privada de pagamentos — somente ofertas próprias.
//
// Estado atual: MODO TESTE. Nenhum dinheiro real passa por aqui.
// O provedor é simulado: Pix gera código de teste, cartão aceita só os
// tokens de teste e a confirmação chega pelo webhook de teste assinado.
// A integração com um provedor autorizado entra depois, atrás destas
// mesmas rotas, sem mudar o contrato para as páginas.
//
// Regras que não mudam quando o provedor real entrar:
// - valor sempre do catálogo interno, nunca do navegador;
// - produto só libera com confirmação validada (webhook), nunca por
//   retorno de página;
// - chamada repetida com a mesma chave de idempotência não duplica;
// - número de cartão nunca passa por este módulo (só token do provedor);
// - segredos só via env/secret, nunca no código.
//
// Ligar: PAGAMENTOS_MODO=teste e PAGAMENTOS_API_KEY como secret.
// Sem isso, todas as rotas respondem 404, como se não existissem.
import { produtoDoCatalogo } from "./catalogo.js";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

const erro = (status, codigo) => json({ ok: false, erro: codigo }, status);

// Armazenamento do protótipo: KV quando o binding PAGAMENTOS existir;
// senão memória do processo (some ao reiniciar — só serve para teste).
const memoria = new Map();

async function guardar(env, chave, valor) {
  if (env.PAGAMENTOS) return env.PAGAMENTOS.put(chave, JSON.stringify(valor));
  memoria.set(chave, valor);
}

async function ler(env, chave) {
  if (env.PAGAMENTOS) {
    const bruto = await env.PAGAMENTOS.get(chave);
    return bruto ? JSON.parse(bruto) : null;
  }
  return memoria.get(chave) || null;
}

function iguais(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (x.length !== y.length || !x) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function autorizado(req, env) {
  return iguais(req.headers.get("x-api-key"), env.PAGAMENTOS_API_KEY);
}

async function corpo(req) {
  try { return await req.json(); } catch { return {}; }
}

function novoId() {
  return "ped_" + crypto.randomUUID().replaceAll("-", "").slice(0, 20);
}

async function criarPedido(req, env) {
  const dados = await corpo(req);
  const produto = produtoDoCatalogo(dados.produto);
  if (!produto) return erro(400, "produto_invalido");
  const email = String(dados.cliente?.email || "").trim().toLowerCase();
  if (!email.includes("@")) return erro(400, "cliente_invalido");

  const chaveIdempotencia = req.headers.get("idempotency-key") || dados.idempotency_key;
  if (chaveIdempotencia) {
    const existente = await ler(env, "idem:" + chaveIdempotencia);
    if (existente) return json({ ok: true, pedido: existente, repetido: true });
  }

  const pedido = {
    id: novoId(),
    produto: String(dados.produto),
    nomeProduto: produto.nome,
    valorCentavos: produto.valorCentavos, // sempre do catálogo
    cliente: { nome: String(dados.cliente?.nome || ""), email },
    utms: dados.utms && typeof dados.utms === "object" ? dados.utms : {},
    estado: "criado",
    modo: "teste",
    criadoEm: new Date().toISOString(),
    eventos: [{ tipo: "criado", em: new Date().toISOString() }],
  };
  await guardar(env, "pedido:" + pedido.id, pedido);
  if (chaveIdempotencia) await guardar(env, "idem:" + chaveIdempotencia, pedido);
  return json({ ok: true, pedido }, 201);
}

async function gerarPix(req, env, id) {
  const pedido = await ler(env, "pedido:" + id);
  if (!pedido) return erro(404, "pedido_nao_encontrado");
  if (pedido.estado === "pago") return erro(409, "pedido_ja_pago");
  pedido.estado = "aguardando_pagamento";
  pedido.pix = {
    copiaECola: `PIX-TESTE-${pedido.id}-${pedido.valorCentavos}`,
    expiraEm: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
  pedido.eventos.push({ tipo: "pix_gerado", em: new Date().toISOString() });
  await guardar(env, "pedido:" + id, pedido);
  return json({ ok: true, pedido });
}

async function processarCartao(req, env, id) {
  const pedido = await ler(env, "pedido:" + id);
  if (!pedido) return erro(404, "pedido_nao_encontrado");
  if (pedido.estado === "pago") return erro(409, "pedido_ja_pago");
  const dados = await corpo(req);
  // Só token do provedor. Número de cartão nunca chega aqui.
  if (dados.token === "tok_teste_aprovado") {
    pedido.estado = "aguardando_pagamento"; // confirmação final é do webhook
    pedido.eventos.push({ tipo: "cartao_autorizado_teste", em: new Date().toISOString() });
    await guardar(env, "pedido:" + id, pedido);
    return json({ ok: true, pedido, aguardandoConfirmacao: true });
  }
  pedido.estado = "recusado";
  pedido.eventos.push({ tipo: "cartao_recusado_teste", em: new Date().toISOString() });
  await guardar(env, "pedido:" + id, pedido);
  return json({ ok: false, erro: "cartao_recusado", pedido }, 402);
}

async function webhookProvedor(req, env) {
  // No provedor real, aqui entra a validação da assinatura dele.
  // No modo teste, o segredo compartilhado faz esse papel.
  if (!iguais(req.headers.get("x-webhook-secret"), env.PAGAMENTOS_WEBHOOK_SECRET)) {
    return erro(401, "assinatura_invalida");
  }
  const dados = await corpo(req);
  const pedido = await ler(env, "pedido:" + String(dados.pedidoId || ""));
  if (!pedido) return erro(404, "pedido_nao_encontrado");
  if (Number(dados.valorCentavos) !== pedido.valorCentavos) return erro(400, "valor_divergente");

  const tipo = String(dados.tipo || "");
  if (tipo === "pago") {
    if (pedido.estado !== "pago") { // idempotente: evento repetido não repete efeito
      pedido.estado = "pago";
      pedido.pagoEm = new Date().toISOString();
      pedido.eventos.push({ tipo: "pago", em: pedido.pagoEm });
      await guardar(env, "pedido:" + pedido.id, pedido);
    }
    return json({ ok: true, pedido });
  }
  if (tipo === "reembolsado" || tipo === "chargeback") {
    pedido.estado = tipo;
    pedido.eventos.push({ tipo, em: new Date().toISOString() });
    await guardar(env, "pedido:" + pedido.id, pedido);
    return json({ ok: true, pedido });
  }
  return erro(400, "evento_desconhecido");
}

async function reembolsar(req, env, id) {
  const pedido = await ler(env, "pedido:" + id);
  if (!pedido) return erro(404, "pedido_nao_encontrado");
  if (pedido.estado !== "pago") return erro(409, "pedido_nao_pago");
  pedido.estado = "reembolsado";
  pedido.eventos.push({ tipo: "reembolso_solicitado_teste", em: new Date().toISOString() });
  await guardar(env, "pedido:" + id, pedido);
  return json({ ok: true, pedido });
}

export async function rotaPagamentos(req, env, url) {
  if (env.PAGAMENTOS_MODO !== "teste" || !env.PAGAMENTOS_API_KEY) {
    return new Response("Não encontrado", { status: 404 });
  }
  const p = url.pathname;
  if (p === "/api/pagamentos/webhooks/provedor" && req.method === "POST") {
    return webhookProvedor(req, env);
  }
  if (!autorizado(req, env)) return erro(401, "nao_autorizado");
  if (p === "/api/pagamentos/pedidos" && req.method === "POST") return criarPedido(req, env);

  const m = p.match(/^\/api\/pagamentos\/pedidos\/([^/]+)(\/(pix|cartao|reembolso))?$/);
  if (m) {
    const [, id, , acao] = m;
    if (!acao && req.method === "GET") {
      const pedido = await ler(env, "pedido:" + id);
      return pedido ? json({ ok: true, pedido }) : erro(404, "pedido_nao_encontrado");
    }
    if (acao === "pix" && req.method === "POST") return gerarPix(req, env, id);
    if (acao === "cartao" && req.method === "POST") return processarCartao(req, env, id);
    if (acao === "reembolso" && req.method === "POST") return reembolsar(req, env, id);
  }
  return erro(404, "rota_nao_encontrada");
}
