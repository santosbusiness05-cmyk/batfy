# API privada de pagamentos (modo teste)

Módulo de pagamentos do santosfoundry, somente para ofertas próprias.
Nenhum dinheiro real passa por aqui nesta fase: o provedor é simulado.

## Como ligar o modo teste

Segredos/variáveis no Worker (nunca no código):

- `PAGAMENTOS_MODO=teste`
- `PAGAMENTOS_API_KEY` — chave que o backend do checkout usa no cabeçalho `x-api-key`
- `PAGAMENTOS_WEBHOOK_SECRET` — segredo do webhook de teste

Sem `PAGAMENTOS_MODO=teste` e sem chave, as rotas respondem 404.

Armazenamento: se existir binding KV chamado `PAGAMENTOS`, os pedidos
ficam nele. Sem binding, ficam em memória do processo (só para teste).

## Rotas

- `POST /api/pagamentos/pedidos` — cria pedido pelo código do produto
- `POST /api/pagamentos/pedidos/:id/pix` — gera Pix de teste
- `POST /api/pagamentos/pedidos/:id/cartao` — token `tok_teste_aprovado` ou outro para recusa
- `GET /api/pagamentos/pedidos/:id` — consulta o pedido
- `POST /api/pagamentos/pedidos/:id/reembolso` — reembolsa pedido pago
- `POST /api/pagamentos/webhooks/provedor` — confirmação assinada (`x-webhook-secret`)

## Regras

Valor sempre do catálogo interno (`catalogo.js`), nunca do navegador.
Produto só libera com confirmação validada pelo webhook.
Chamada repetida com a mesma `idempotency-key` não duplica pedido.
Número de cartão nunca passa por este módulo, só token do provedor.

## Próximo passo

Escolher um provedor autorizado e trocar a simulação pela integração
real atrás destas mesmas rotas, primeiro no ambiente de teste dele.
