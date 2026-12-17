// Order bump: a Cakto manda cada produto do mesmo checkout como um pedido separado (mesmo cliente, mesmo segundo).
// A UTMify conta isso como 1 venda; aqui também: mesma plataforma + mesmo cliente em até 3 min = 1 compra.
export function agruparCompras(pagos) {
  const grupos = [], ultimo = new Map();
  for (const p of [...pagos].sort((a, b) => a.criado_em - b.criado_em)) {
    const quem = p.email_sha256 || p.cliente_email || p.telefone_sha256;
    const k = quem ? `${p.plataforma}|${quem}` : null;
    const g = k && ultimo.get(k);
    if (g && p.criado_em - g.ate <= 3 * 60000) { g.pedidos.push(p); g.ate = p.criado_em; continue; }
    const novo = { pedidos: [p], ate: p.criado_em };
    grupos.push(novo); if (k) ultimo.set(k, novo);
  }
  return grupos;
}

// Pedidos que são order bump de outro (não contam como venda nova; o faturamento continua entrando).
// Calcular sobre o mesmo conjunto que vai ser contado (depois dos filtros).
export function pedidosBump(pagos) {
  const extras = new Set();
  for (const g of agruparCompras(pagos)) for (const p of g.pedidos.slice(1)) extras.add(p);
  return extras;
}
