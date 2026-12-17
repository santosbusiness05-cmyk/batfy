// De qual visita veio esta venda. Três chaves, nesta ordem:
// 1. lead id — o script põe sck=bc_<lead> em todo link de checkout e o checkout devolve o sck. Casamento exato.
//    (Nas páginas antigas deste Worker o elo é o `callback`/`sck` com o vid: também vale como lead id.)
// 2. e-mail (SHA-256) — digitado na página (evento Lead). Pega quem comprou por outro link.
// 3. telefone (SHA-256) — mesma ideia, mais fraco.
// Empate em e-mail/telefone: o visitante visto por último.
import { sha256, telefoneParaHash } from "./pedido.js";

const PREFIXO_DO_LEAD = "bc_";
const LEAD_ID = /^[A-Za-z0-9_-]{16,40}$/;

// Visitante = { id, leadId, atualizadoEm: Date, ultimoToque: {..}|null, primeiroToque: {..}|null }

export async function chavesDeBusca(pedido) {
  const sck = pedido.rastreio.sck || "";
  const candidato = sck.startsWith(PREFIXO_DO_LEAD) ? sck.slice(PREFIXO_DO_LEAD.length) : "";
  const telefone = telefoneParaHash(pedido.cliente.telefone);
  return {
    leadId: LEAD_ID.test(candidato) ? candidato : null,
    emailSha256: pedido.cliente.email ? await sha256(pedido.cliente.email) : null,
    telefoneSha256: telefone ? await sha256(telefone) : null,
  };
}

function maisRecente(lista) {
  return (lista || []).reduce((melhor, v) => (!melhor || v.atualizadoEm > melhor.atualizadoEm ? v : melhor), null);
}

export function escolherVisitante({ porLead, porEmail, porTelefone }) {
  if (porLead) return { visitante: porLead, como: "lead" };
  const e = maisRecente(porEmail);
  if (e) return { visitante: e, como: "email" };
  const t = maisRecente(porTelefone);
  if (t) return { visitante: t, como: "telefone" };
  return null;
}

// As UTMs da venda no painel e no Purchase. Com visitante, o toque dele vence o rastreio do checkout:
// é o pacote inteiro gravado na página (conjunto, anúncio, posicionamento, click ids), e não as 5 chaves
// que o checkout repassa. O sck e o src do checkout ficam (são o elo).
export function atribuicaoDaVenda(pedido, visitante) {
  const toque = (visitante && (visitante.ultimoToque || visitante.primeiroToque)) || null;
  if (!toque) return { ...pedido.rastreio };
  const elo = {};
  if (pedido.rastreio.sck) elo.sck = pedido.rastreio.sck;
  if (pedido.rastreio.src && !toque.src) elo.src = pedido.rastreio.src;
  const semMeta = Object.fromEntries(Object.entries(toque).filter(([k]) => k !== "landing_url" && k !== "em"));
  return { ...semMeta, ...elo };
}
