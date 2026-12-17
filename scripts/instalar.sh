#!/bin/sh
# Instala o Batfy na conta da Cloudflare de quem roda (npm run instalar).
# Pergunta o que precisa; nada de senha fica no repositório.
# Sem perguntas (para automação): BATFY_NOME, BATFY_PIXEL_ID, BATFY_META_CONTAS, BATFY_META_TOKEN,
# BATFY_SEM_PERGUNTAS=1 e, no lugar do login no navegador, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID.
set -eu
cd "$(dirname "$0")/.."

pergunta() { # pergunta "texto" VARIAVEL_PADRAO → responde em $RESP
  if [ "${BATFY_SEM_PERGUNTAS:-}" = "1" ]; then RESP="$2"; return; fi
  printf '%s ' "$1" >&2; read -r RESP; [ -n "$RESP" ] || RESP="$2"
}
segredo() { # igual, sem mostrar o que se digita
  if [ "${BATFY_SEM_PERGUNTAS:-}" = "1" ]; then RESP="$2"; return; fi
  printf '%s ' "$1" >&2; stty -echo 2>/dev/null || true; read -r RESP; stty echo 2>/dev/null || true; printf '\n' >&2
  [ -n "$RESP" ] || RESP="$2"
}
trocar() { # trocar 'texto antigo' 'texto novo' (no wrangler.jsonc)
  node -e 'const fs=require("fs");const [a,b]=process.argv.slice(1);const s=fs.readFileSync("wrangler.jsonc","utf8");if(!s.includes(a))process.exit(1);fs.writeFileSync("wrangler.jsonc",s.replace(a,b))' "$1" "$2"
}
export WRANGLER_HIDE_BANNER=true
W="npx --yes wrangler"

echo "== Batfy: instalação =="
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<19)){console.error("Precisa do Node 22.19 ou mais novo (https://nodejs.org). Você tem "+process.versions.node);process.exit(1)}'
[ -d node_modules/wrangler ] || npm install --no-fund --no-audit

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  $W whoami >/dev/null 2>&1 || $W login
fi

pergunta "Nome do Worker (vira o endereço https://NOME.SUA-CONTA.workers.dev) [batfy]:" "${BATFY_NOME:-batfy}"
NOME="$RESP"
trocar '"name": "batfy"' "\"name\": \"$NOME\"" || true

if grep -q PREENCHIDO_PELO_INSTALADOR wrangler.jsonc; then
  echo "Criando o banco de visitas (KV)..."
  KV=$($W kv namespace create "$NOME-visitas" 2>&1 | grep -oE '[a-f0-9]{32}' | head -1)
  [ -n "$KV" ] || { echo "Não consegui criar o KV. Rode: npx wrangler kv namespace create $NOME-visitas e cole o id no wrangler.jsonc"; exit 1; }
  trocar PREENCHIDO_PELO_INSTALADOR "$KV"
fi

pergunta "ID do Pixel da Meta (Gerenciador de Eventos; Enter para depois):" "${BATFY_PIXEL_ID:-}"
[ -z "$RESP" ] || trocar '"PIXEL_ID": ""' "\"PIXEL_ID\": \"$RESP\"" || true
pergunta "Contas de anúncio para ler, separadas por vírgula (Enter = todas que o token vê):" "${BATFY_META_CONTAS:-}"
[ -z "$RESP" ] || trocar '"META_CONTAS": ""' "\"META_CONTAS\": \"$RESP\"" || true

echo "Publicando..."
URL=$($W deploy 2>&1 | tee /dev/stderr | grep -oE 'https://[a-zA-Z0-9.-]+\.workers\.dev' | head -1)

if [ -f .batfy-painel.txt ]; then
  PAINEL=$(cat .batfy-painel.txt)
else
  PAINEL=$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')
  umask 077; printf '%s' "$PAINEL" > .batfy-painel.txt
  printf '%s' "$PAINEL" | $W secret put PAINEL_TOKEN >/dev/null
fi

segredo "Token da Meta (usuário do sistema do Business Manager, com ads_read e acesso ao pixel; Enter para depois):" "${BATFY_META_TOKEN:-}"
if [ -n "$RESP" ]; then
  printf '%s' "$RESP" | $W secret put META_ADS_TOKEN >/dev/null
  printf '%s' "$RESP" | $W secret put META_TOKEN >/dev/null
  if [ -n "$URL" ]; then
    echo "Lendo os últimos 90 dias de gasto da Meta..."
    DESDE=$(node -e 'console.log(new Date(Date.now()-90*864e5).toISOString().slice(0,10))')
    curl -s -X POST -H "accept: application/json" -F "desde=$DESDE" "$URL/painel/$PAINEL/meta-ler" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const d=JSON.parse(s);console.log(d.ok?`Meta: ${d.contas} conta(s), R$ ${d.total} desde ${d.desde}`:`Meta: ${d.erro}`)}catch{console.log("Meta: sem resposta; use Integrações → Anúncios → Ler agora")}})'
  fi
fi

echo
echo "== Pronto =="
echo "Painel: ${URL:-https://$NOME.SUA-CONTA.workers.dev}/painel/$PAINEL"
echo "(a senha do painel também ficou no arquivo .batfy-painel.txt; guarde e não compartilhe)"
echo "Próximos passos: LEIA-ME.md, parte 3 (webhooks do checkout) e parte 4 (script nas páginas)."
