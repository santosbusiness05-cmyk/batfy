// Durable Object com o banco SQLite do rastreio. Uma instância só ("principal"): o volume é de uma conta.
// Fala por fetch (POST https://rastreio/<acao> com JSON), sem importar "cloudflare:workers",
// para os testes do Node continuarem importando worker.js.
import { acharEntrada, criarEntrada, criarTabelas, desativarEntrada, compraEntrada, compraWebhook, listarEntradas, listarPedidos, marcarEnvio, registrarPedido, usoDoRastreio, faturamentoDesde, registrarEventoRecebido, listarEventos,
  criarWebhook, acharWebhook, listarWebhooks, ativarWebhook, renomearWebhook, apagarWebhook, contarWebhook } from "./banco.js";

export function adaptadorSql(sql) {
  return { exec: (q, ...b) => sql.exec(q, ...b).toArray() };
}

export class RastreioDB {
  constructor(state) {
    this.db = adaptadorSql(state.storage.sql);
    criarTabelas(this.db);
  }

  async fetch(req) {
    const acao = new URL(req.url).pathname.slice(1);
    const d = req.method === "POST" ? await req.json() : {};
    const db = this.db;
    const r = {
      registrar: () => registrarPedido(db, d.pedido, d.extras),
      marcar: () => marcarEnvio(db, d.plataforma, d.pedidoId, d.capiStatus, d.capiDetalhe),
      pedidos: () => listarPedidos(db, d),
      "entrada-criar": () => criarEntrada(db, d.nome, d.provedor),
      "entrada-achar": () => acharEntrada(db, d.token),
      entradas: () => listarEntradas(db),
      "entrada-desativar": () => desativarEntrada(db, d.id),
      "entrada-compra": () => compraEntrada(db, d.id, d.ligado),
      uso: () => usoDoRastreio(db),
      "faturamento-desde": () => faturamentoDesde(db, Number(d.desde) || 0),
      evento: () => registrarEventoRecebido(db, d),
      eventos: () => listarEventos(db, d),
      "webhook-criar": () => criarWebhook(db, d),
      "webhook-achar": () => acharWebhook(db, d.id),
      webhooks: () => listarWebhooks(db),
      "webhook-ativo": () => ativarWebhook(db, d.id, d.ativo),
      "webhook-renomear": () => renomearWebhook(db, d.id, d.nome),
      "webhook-compra": () => compraWebhook(db, d.id, d.ligado),
      "webhook-apagar": () => apagarWebhook(db, d.id),
      "webhook-recebido": () => contarWebhook(db, d.id),
    }[acao];
    if (!r) return new Response("ação desconhecida", { status: 404 });
    return Response.json((await r()) ?? null);
  }
}

// Lado do Worker: chama o objeto.
export async function banco(env, acao, dados = {}) {
  const stub = env.RASTREIO.get(env.RASTREIO.idFromName("principal"));
  const r = await stub.fetch(`https://rastreio/${acao}`, { method: "POST", body: JSON.stringify(dados), headers: { "content-type": "application/json" } });
  if (!r.ok) throw new Error(`rastreio ${acao}: ${r.status}`);
  return r.json();
}
