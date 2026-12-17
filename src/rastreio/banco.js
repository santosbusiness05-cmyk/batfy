// Banco do rastreio: SQLite de um Durable Object (RastreioDB, ver objeto.js).
// Por que não D1: o token de deploy deste Worker não tem permissão de D1, e o SQLite do Durable Object
// publica junto com o Worker. A prévia (outro nome de Worker) ganha o próprio banco: teste não suja produção.
// Funções puras sobre `db.exec(sql, ...binds) → linhas[]`, para testar no Node com node:sqlite.
import { sha256 } from "./pedido.js";

export const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS pedidos (
    plataforma TEXT NOT NULL, pedido_id TEXT NOT NULL,
    status TEXT NOT NULL, metodo TEXT NOT NULL,
    criado_em INTEGER NOT NULL, aprovado_em INTEGER, reembolsado_em INTEGER,
    moeda TEXT NOT NULL, total_cents INTEGER NOT NULL, taxa_cents INTEGER, comissao_cents INTEGER,
    cliente_nome TEXT, cliente_email TEXT, email_sha256 TEXT, telefone_sha256 TEXT,
    produtos TEXT NOT NULL, rastreio TEXT NOT NULL, atribuicao TEXT NOT NULL,
    visita_id TEXT, casou_por TEXT, entrada TEXT NOT NULL,
    capi_status TEXT NOT NULL DEFAULT 'pendente', capi_detalhe TEXT,
    atualizado_em INTEGER NOT NULL,
    PRIMARY KEY (plataforma, pedido_id))`,
  `CREATE INDEX IF NOT EXISTS pedidos_por_data ON pedidos (criado_em DESC)`,
  `CREATE INDEX IF NOT EXISTS pedidos_por_email ON pedidos (email_sha256)`,
  `CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, recebido_em INTEGER NOT NULL, origem TEXT NOT NULL, evento TEXT,
    pedido_id TEXT, produto TEXT, valor_cents INTEGER, status_lido TEXT, resultado TEXT NOT NULL, detalhe TEXT)`,
  `CREATE INDEX IF NOT EXISTS eventos_por_data ON eventos (recebido_em DESC)`,
  `CREATE TABLE IF NOT EXISTS entradas (
    id TEXT PRIMARY KEY, nome TEXT NOT NULL, provedor TEXT NOT NULL,
    token_sha256 TEXT NOT NULL UNIQUE, ativo INTEGER NOT NULL DEFAULT 1, criado_em INTEGER NOT NULL)`,
  // Webhooks das plataformas de venda (14/12): o id é o segredo da URL pública /wh/<id>.
  `CREATE TABLE IF NOT EXISTS webhooks (
    id TEXT PRIMARY KEY, nome TEXT NOT NULL, plataforma TEXT NOT NULL, token_plataforma TEXT,
    ativo INTEGER NOT NULL DEFAULT 1, criado_em INTEGER NOT NULL, recebidos INTEGER NOT NULL DEFAULT 0, ultimo_em INTEGER)`,
];

export function criarTabelas(db) {
  for (const comando of ESQUEMA) db.exec(comando);
  try { db.exec("ALTER TABLE pedidos ADD COLUMN pais TEXT"); } catch { /* já existe */ }
  // 16/12: chave por checkout "mandar a Compra à Meta" (desligada: o checkout pode já ter o pixel e contaria 2x)
  try { db.exec("ALTER TABLE webhooks ADD COLUMN enviar_compra INTEGER NOT NULL DEFAULT 0"); } catch { /* já existe */ }
  try { db.exec("ALTER TABLE entradas ADD COLUMN enviar_compra INTEGER NOT NULL DEFAULT 0"); } catch { /* já existe */ }
}

// Status só avança: um "aguardando" atrasado não desfaz um "pago"; reembolso/chargeback depois de pago vale.
const PESO = { aguardando: 0, recusado: 1, pago: 2, reembolsado: 3, chargeback: 3 };

const ms = (d) => (d instanceof Date ? d.getTime() : d == null ? null : new Date(d).getTime());

// extras = { entrada, emailSha256, telefoneSha256, atribuicao, visitaId, casouPor, capiStatus, capiDetalhe }
// Devolve { gravado: boolean, statusAnterior: string|null, novo: boolean }.
export function registrarPedido(db, pedido, extras, agora = Date.now()) {
  const [antigo] = db.exec("SELECT status, criado_em FROM pedidos WHERE plataforma = ? AND pedido_id = ?", pedido.plataforma, pedido.pedidoId);
  if (antigo && PESO[pedido.status] < PESO[antigo.status]) return { gravado: false, statusAnterior: antigo.status, novo: false };
  const valores = [
    pedido.status, pedido.metodo,
    antigo ? antigo.criado_em : ms(pedido.criadoEm), // criado_em nunca muda (regra da UTMify)
    ms(pedido.aprovadoEm), ms(pedido.reembolsadoEm),
    pedido.moeda, pedido.totalCentavos, pedido.taxaCentavos, pedido.comissaoCentavos,
    pedido.cliente.nome, pedido.cliente.email, extras.emailSha256 || null, extras.telefoneSha256 || null,
    JSON.stringify(pedido.produtos), JSON.stringify(pedido.rastreio), JSON.stringify(extras.atribuicao || pedido.rastreio),
    extras.visitaId || null, extras.casouPor || null, extras.entrada,
    extras.capiStatus || "pendente", extras.capiDetalhe || null, (pedido.cliente && pedido.cliente.pais) || null, agora,
  ];
  if (antigo) {
    db.exec(`UPDATE pedidos SET status=?, metodo=?, criado_em=?, aprovado_em=COALESCE(?, aprovado_em), reembolsado_em=COALESCE(?, reembolsado_em),
      moeda=?, total_cents=?, taxa_cents=COALESCE(?, taxa_cents), comissao_cents=COALESCE(?, comissao_cents),
      cliente_nome=COALESCE(?, cliente_nome), cliente_email=COALESCE(?, cliente_email), email_sha256=COALESCE(?, email_sha256), telefone_sha256=COALESCE(?, telefone_sha256),
      produtos=?, rastreio=?, atribuicao=?, visita_id=COALESCE(?, visita_id), casou_por=COALESCE(?, casou_por), entrada=?,
      capi_status=?, capi_detalhe=?, pais=COALESCE(?, pais), atualizado_em=? WHERE plataforma=? AND pedido_id=?`, ...valores, pedido.plataforma, pedido.pedidoId);
  } else {
    db.exec(`INSERT INTO pedidos (status, metodo, criado_em, aprovado_em, reembolsado_em, moeda, total_cents, taxa_cents, comissao_cents,
      cliente_nome, cliente_email, email_sha256, telefone_sha256, produtos, rastreio, atribuicao, visita_id, casou_por, entrada,
      capi_status, capi_detalhe, pais, atualizado_em, plataforma, pedido_id) VALUES (${valores.map(() => "?").join(",")}, ?, ?)`, ...valores, pedido.plataforma, pedido.pedidoId);
  }
  return { gravado: true, statusAnterior: antigo ? antigo.status : null, novo: !antigo };
}

export function marcarEnvio(db, plataforma, pedidoId, capiStatus, capiDetalhe) {
  db.exec("UPDATE pedidos SET capi_status = ?, capi_detalhe = ? WHERE plataforma = ? AND pedido_id = ?", capiStatus, capiDetalhe || null, plataforma, pedidoId);
}

function lerLinha(l) {
  return { ...l, produtos: JSON.parse(l.produtos), rastreio: JSON.parse(l.rastreio), atribuicao: JSON.parse(l.atribuicao) };
}

// Pedidos de um intervalo [desde, ate) em ms, mais novos primeiro.
export function listarPedidos(db, { desde = 0, ate = 8.64e15, limite = 500 } = {}) {
  return db.exec("SELECT * FROM pedidos WHERE criado_em >= ? AND criado_em < ? ORDER BY criado_em DESC LIMIT ?", desde, ate, limite).map(lerLinha);
}

// ---------- entradas (tokens no formato da UTMify) ----------
function tokenAleatorio() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Cria uma entrada e devolve o token UMA vez (no banco fica só o hash).
export async function criarEntrada(db, nome, provedor, agora = Date.now()) {
  const token = tokenAleatorio();
  const id = tokenAleatorio().slice(0, 12);
  db.exec("INSERT INTO entradas (id, nome, provedor, token_sha256, criado_em) VALUES (?, ?, ?, ?, ?)", id, nome, provedor, await sha256(token), agora);
  return { id, token };
}

export async function acharEntrada(db, token) {
  if (typeof token !== "string" || token.length < 16 || token.length > 200) return null;
  const [linha] = db.exec("SELECT id, nome, provedor, enviar_compra FROM entradas WHERE token_sha256 = ? AND ativo = 1", await sha256(token));
  return linha || null;
}

export function listarEntradas(db) {
  return db.exec("SELECT id, nome, provedor, ativo, criado_em, enviar_compra FROM entradas ORDER BY criado_em");
}

export function desativarEntrada(db, id) {
  db.exec("UPDATE entradas SET ativo = 0 WHERE id = ?", id);
}

export function compraEntrada(db, id, ligado) {
  db.exec("UPDATE entradas SET enviar_compra = ? WHERE id = ?", ligado ? 1 : 0, String(id || ""));
  return { ok: true };
}

// ---------- webhooks das plataformas de venda (URL /wh/<id>) ----------
// O id tem 32 caracteres hex (16 bytes aleatórios): é ele que autentica a URL.
export const ID_WEBHOOK = /^[a-f0-9]{32}$/;
const nomeLimpo = (n) => String(n || "").replace(/\s+/g, " ").trim().slice(0, 60);

// token_plataforma: obrigatório no cadastro pela tela; sem ele o receptor recusa (token da Kiwify, hottok da Hotmart, token da PerfectPay, segredo da TMB).
export function criarWebhook(db, { nome, plataforma, tokenPlataforma }, agora = Date.now()) {
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const token = typeof tokenPlataforma === "string" && tokenPlataforma.trim() ? tokenPlataforma.trim().slice(0, 200) : null;
  db.exec("INSERT INTO webhooks (id, nome, plataforma, token_plataforma, criado_em) VALUES (?, ?, ?, ?, ?)", id, nomeLimpo(nome) || plataforma, plataforma, token, agora);
  return { id, nome: nomeLimpo(nome) || plataforma, plataforma, ativo: 1, criado_em: agora, recebidos: 0, ultimo_em: null, com_token: token ? 1 : 0 };
}

// Uso interno do receptor: devolve o token da plataforma. Nunca mandar para a tela.
export function acharWebhook(db, id) {
  if (typeof id !== "string" || !ID_WEBHOOK.test(id)) return null;
  const [l] = db.exec("SELECT id, nome, plataforma, token_plataforma, ativo, enviar_compra FROM webhooks WHERE id = ?", id);
  return l || null;
}

// Para a tela: sem o token, só se ele existe.
export function listarWebhooks(db) {
  return db.exec("SELECT id, nome, plataforma, ativo, criado_em, recebidos, ultimo_em, enviar_compra, CASE WHEN token_plataforma IS NULL THEN 0 ELSE 1 END AS com_token FROM webhooks ORDER BY criado_em");
}

export function ativarWebhook(db, id, ativo) {
  db.exec("UPDATE webhooks SET ativo = ? WHERE id = ?", ativo ? 1 : 0, String(id || ""));
  return { ok: true };
}

export function compraWebhook(db, id, ligado) {
  db.exec("UPDATE webhooks SET enviar_compra = ? WHERE id = ?", ligado ? 1 : 0, String(id || ""));
  return { ok: true };
}

export function renomearWebhook(db, id, nome) {
  const n = nomeLimpo(nome);
  if (!n) return { ok: false };
  db.exec("UPDATE webhooks SET nome = ? WHERE id = ?", n, String(id || ""));
  return { ok: true };
}

export function apagarWebhook(db, id) {
  db.exec("DELETE FROM webhooks WHERE id = ?", String(id || ""));
  return { ok: true };
}

export function contarWebhook(db, id, agora = Date.now()) {
  db.exec("UPDATE webhooks SET recebidos = recebidos + 1, ultimo_em = ? WHERE id = ?", agora, String(id || ""));
  return { ok: true };
}

// Uso das entradas e do envio à Meta, para a tela de Integrações.
export function usoDoRastreio(db, agora = Date.now()) {
  const desde = agora - 30 * 86400000;
  const porEntrada = db.exec(`SELECT entrada, plataforma, COUNT(*) AS n, SUM(CASE WHEN status = 'pago' THEN 1 ELSE 0 END) AS pagos, MAX(criado_em) AS ultimo
    FROM pedidos GROUP BY entrada, plataforma ORDER BY ultimo DESC`);
  const capi = db.exec("SELECT capi_status AS status, COUNT(*) AS n FROM pedidos WHERE criado_em >= ? AND status = 'pago' GROUP BY capi_status", desde);
  const [c] = db.exec("SELECT COUNT(*) AS pagos, SUM(CASE WHEN casou_por IS NOT NULL THEN 1 ELSE 0 END) AS casou, SUM(CASE WHEN atribuicao LIKE '%utm_source%' THEN 1 ELSE 0 END) AS comUtm FROM pedidos WHERE criado_em >= ? AND status = 'pago'", desde);
  return { porEntrada, capi, pagos30: (c && c.pagos) || 0, casou30: (c && c.casou) || 0, comUtm30: (c && c.comUtm) || 0 };
}

// Líquido das vendas pagas (sem teste de R$ 0) criadas a partir de "desde" (ms).
export function faturamentoDesde(db, desde = 0) {
  const [l] = db.exec("SELECT SUM(total_cents - COALESCE(taxa_cents, 0)) AS c FROM pedidos WHERE status = 'pago' AND total_cents > 0 AND criado_em >= ?", desde);
  return (l && l.c) || 0;
}

// ---------- eventos recebidos (webhooks e API), para a tela Eventos ----------
// resultado: gravado | atualizado | repetido | ignorado | recusado | erro | recuperacao
const MAX_EVENTOS = 20000;
export function registrarEventoRecebido(db, e, agora = Date.now()) {
  const t = (v, n) => (v === null || v === undefined ? null : String(v).slice(0, n));
  db.exec("INSERT INTO eventos (recebido_em, origem, evento, pedido_id, produto, valor_cents, status_lido, resultado, detalhe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    agora, t(e.origem, 60) || "?", t(e.evento, 60), t(e.pedidoId, 80), t(e.produto, 160), Number.isFinite(Number(e.valorCents)) ? Math.round(Number(e.valorCents)) : null,
    t(e.statusLido, 30), t(e.resultado, 20) || "?", t(e.detalhe, 300));
  const [c] = db.exec("SELECT COUNT(*) AS n FROM eventos");
  if (c && c.n > MAX_EVENTOS + 500) db.exec("DELETE FROM eventos WHERE id IN (SELECT id FROM eventos ORDER BY id ASC LIMIT ?)", c.n - MAX_EVENTOS);
  return { ok: true };
}

export function listarEventos(db, { desde = 0, ate = 8.64e15, origem = "", resultado = "", limite = 500 } = {}) {
  const w = ["recebido_em >= ?", "recebido_em < ?"], b = [desde, ate];
  if (origem) { w.push("origem = ?"); b.push(origem); }
  if (resultado) { w.push("resultado = ?"); b.push(resultado); }
  const linhas = db.exec(`SELECT * FROM eventos WHERE ${w.join(" AND ")} ORDER BY id DESC LIMIT ?`, ...b, Math.min(2000, Number(limite) || 500));
  const resumo = db.exec(`SELECT origem, resultado, COUNT(*) AS n, MAX(recebido_em) AS ultimo FROM eventos WHERE recebido_em >= ? AND recebido_em < ? GROUP BY origem, resultado`, desde, ate);
  const ultimos = db.exec("SELECT origem, MAX(recebido_em) AS ultimo FROM eventos GROUP BY origem");
  return { linhas, resumo, ultimos };
}
