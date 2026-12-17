import test from "node:test";
import assert from "node:assert/strict";
import { lerFiltrosPedidos, montarPedidos, htmlPedidosUtmify, liquidoDoPedido } from "../src/rastreio/pedidos.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ped = (id, t, status, extra = {}) => ({ plataforma: "cakto", pedido_id: id, criado_em: t, status, metodo: "pix", total_cents: 4700, entrada: "webhook:cakto", cliente_email: "a@b.c", produtos: [{ nome: "Curso Principal" }], atribuicao: { utm_source: "FB", utm_campaign: "CURSO PRINCIPAL|123", utm_term: "456" }, capi_status: "desligado", ...extra });

test("pedidos: filtros da UTMify (status, produto, data) e mais novo primeiro", () => {
  const f = lerFiltrosPedidos(new URLSearchParams("status=pago&p=7d"));
  assert.deepEqual(f, { p: "7d", status: "pago", produto: "", pg: 1 });
  assert.equal(lerFiltrosPedidos(new URLSearchParams("p=total&status=xx")).p, "hoje");
  const d = montarPedidos([ped("a", 1, "pago", { cliente_email: "um@x.y" }), ped("b", 3, "pago", { cliente_email: "dois@x.y" }), ped("c", 2, "aguardando"), ped("d", 4, "pago", { produtos: [{ nome: "Kit" }] })], { ...f, produto: "Curso Principal" });
  assert.deepEqual(d.linhas.map((p) => p.pedido_id), ["b", "a"]);
  assert.deepEqual(d.produtos, ["Curso Principal", "Kit"]);
  assert.equal(d.total.n, 2); assert.equal(d.total.bruto, 9400);
});

test("pedidos: tabela com as colunas da UTMify, total no topo, N/A nas UTMs vazias e trilha da venda", () => {
  const f = lerFiltrosPedidos(new URLSearchParams(""));
  const h = htmlPedidosUtmify(montarPedidos([ped("a", 1, "pago", { cliente_nome: "<script>x</script>" })], f), f, { esc });
  for (const col of ["Data", "Status", "Produto", "Fat. Bruto", "Fat. Líquido", "Tipo", "E-mail", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "src", "sck"]) assert.ok(h.includes(`>${col}</th>`), col);
  assert.match(h, /<tr class="pd-tot"><td>1 VENDA</);
  assert.match(h, /Aprovada/); assert.match(h, /pd-na">N\/A/);
  assert.ok(!h.includes("<script>x</script>"));
  assert.match(h, /Trilha da venda/); assert.match(h, /Não enviado \(só gravar\)/);
});

test("pedidos: líquido usa a comissão quando vem, senão bruto menos taxa", () => {
  assert.equal(liquidoDoPedido({ total_cents: 5903, comissao_cents: 5500 }), 5500);
  assert.equal(liquidoDoPedido({ total_cents: 5000, taxa_cents: 300 }), 4700);
});

test("pedidos: order bump marcado na linha e total conta a venda uma vez (igual à UTMify)", () => {
  const f = lerFiltrosPedidos(new URLSearchParams(""));
  const T = 1_800_000_000_000;
  const d = montarPedidos([ped("a", T, "pago", { email_sha256: "x" }), ped("b", T, "pago", { email_sha256: "x", produtos: [{ nome: "Kit" }] }), ped("c", T + 9e6, "pago", { email_sha256: "y" })], f);
  assert.equal(d.total.n, 2); assert.equal(d.total.bruto, 3 * 4700);
  const h = htmlPedidosUtmify(d, f, { esc });
  assert.match(h, /2 VENDAS<small class="pd-tn"> · 3 pedidos/); assert.equal((h.match(/class="pd-bump"/g) || []).length, 1);
});
