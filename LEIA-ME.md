# Batfy

O Batfy rastreia as suas vendas e mostra de qual campanha, conjunto e anúncio da Meta cada venda veio. Ele roda na **sua** conta da Cloudflare, e os dados ficam com você. Não tem mensalidade de terceiros.

**O que ele faz**

- **Painel:** Resumo (faturamento, gasto, lucro, ROAS, ROI, CPA, margem, funil e vendas ao vivo), Meta (contas, campanhas, conjuntos e anúncios, com as vendas de cada um), Criativos, UTMs, Integrações, Relatórios, Pedidos (com a trilha de cada venda) e Eventos.
- **Gasto da Meta:** lido sozinho de hora em hora, pela API oficial. Conecte quantos perfis e Business Managers quiser e ligue conta por conta, pela tela.
- **WhatsApp (opcional):** conecte o número oficial em um clique. A conversa que veio do anúncio "Clique para o WhatsApp" é guardada, e a venda paga do mesmo telefone vai à Meta pelo WhatsApp e conta no ROAS do anúncio.
- **Vendas por webhook:** Cakto, Kiwify, Hotmart, PerfectPay, TMB e Ticto. Também recebe vendas pela API no mesmo formato da UTMify (`POST /api-credentials/orders`).
- **Script de rastreio** para as suas páginas: grava a visita com as UTMs e liga a visita à venda.
- **Compra de volta à Meta:** manda a Compra pela API de Conversões, com as UTMs, o fbp/fbc e o IP da visita. Você liga esse envio checkout por checkout.

---

## 1. O que você precisa

| Item | Onde |
|---|---|
| Conta na Cloudflare | https://dash.cloudflare.com/sign-up. O plano grátis serve para começar. Com muitas contas de anúncio ou muito tráfego, use o Workers Paid (US$ 5/mês). |
| Node.js 22.19 ou mais novo | https://nodejs.org (versão LTS). |
| Token da Meta | No seu Business Manager. Veja o passo a passo logo abaixo. Dá para colar depois, pela tela (Integrações → Anúncios). |
| ID do seu Pixel | Gerenciador de Eventos → seu pixel → número embaixo do nome. Também dá para cadastrar depois em Integrações → Pixel. |
| Conta no Zernio (só para o WhatsApp) | https://zernio.com. É paga, cobrada pelo próprio Zernio. Veja a parte 6. |

### Como gerar o token da Meta (5 minutos)

1. Entre em https://business.facebook.com/settings → **Usuários** → **Usuários do sistema** → **Adicionar**. Dê um nome (ex.: "Batfy") e escolha a função **Administrador**.
2. Com o usuário criado, clique em **Atribuir ativos** e marque:
   - as **contas de anúncio** que o Batfy vai ler (permissão de ver desempenho);
   - o seu **pixel** (permissão para gerenciar).
3. Clique em **Gerar novo token**. Escolha qualquer app seu (se não tiver, crie um em https://developers.facebook.com/apps, tipo "Empresa") e defina a validade como **Nunca expira**.
4. Marque as permissões **ads_read** e **business_management**. Marque **ads_management** só se quiser pausar campanhas e mudar orçamento pelo painel.
5. Copie o token. Ele aparece uma vez só. Você vai colá-lo no instalador.

---

## 2. Instalar (um comando)

Na pasta do Batfy, rode:

```bash
npm run instalar
```

O instalador:

- abre o navegador para você entrar na Cloudflare;
- pede o nome do Worker (padrão: `batfy`), o ID do pixel e o token da Meta;
- cria o banco, publica o Batfy e gera a senha do painel;
- lê os últimos 90 dias de gasto da Meta.

No fim ele mostra o endereço do seu painel:

```
Painel: https://batfy.SUA-CONTA.workers.dev/painel/<senha>
```

A senha também fica no arquivo `.batfy-painel.txt`. Esse endereço **é** a senha: não compartilhe.

Pode rodar `npm run instalar` de novo se algo der errado. Ele aproveita o banco e a senha que já existem.

---

## 3. Ligar os checkouts (para as vendas chegarem)

No painel: **Integrações → Webhooks → Nova integração**. Escolha a plataforma e cole a **chave** que a plataforma mostra (o campo é obrigatório). Depois copie a URL gerada (`https://…/wh/…`) e cole na plataforma:

| Plataforma | Onde colar a URL | Chave |
|---|---|---|
| Cakto | Integrações → Webhooks → Adicionar. Marque os eventos de compra, Pix e reembolso. | A chave secreta do webhook |
| Kiwify | Apps → Webhooks → Criar | O token do webhook |
| Hotmart | Ferramentas → Webhook (versão 2.0.0) | O Hottok |
| PerfectPay | Ferramentas → Postback (formato PerfectPay) | O token público |
| TMB | Webhook de Vendas. Crie o cabeçalho `x-webhook-secret` com o mesmo texto que você pôs no Batfy. | O valor do cabeçalho |
| Ticto | Tictools → Webhooks → Adicionar (versão 2.0, formato JSON). Marque Venda Realizada, Pix/Boleto, Reembolso e Chargeback. | O token do webhook |

Outra plataforma que mande vendas no formato da UTMify: **Integrações → Webhooks → Credenciais de API**. Ela recebe o token como `x-api-token` em `POST /api-credentials/orders`.

Para conferir, use o botão de teste da própria plataforma e veja a venda chegar em **Eventos**.

---

## 4. Script nas suas páginas (para a venda casar com o anúncio)

Em **Integrações → UTMs** está a linha pronta. Cole no `<head>` de **todas** as páginas de venda:

```html
<script src="https://SEU-BATFY.workers.dev/r/v1.js" async></script>
```

O script:

- grava a visita com as UTMs;
- cria os cookies `_fbp` e `_fbc` da Meta;
- põe `sck=bc_<visita>` e as UTMs em todo link que leva ao checkout (Cakto, Kiwify, Hotmart, PerfectPay, TMB, Kirvano, Eduzz, Braip, Monetizze e outros).

Quando a venda chega pelo webhook, o Batfy acha a visita por esse `sck` e sabe de qual anúncio ela veio.

### UTMs nos anúncios

Em **Integrações → UTMs**, copie o texto de "Parâmetros de URL" e cole no campo **Parâmetros de URL** de cada anúncio, no Gerenciador de Anúncios.

---

## 5. Mandar a Compra de volta à Meta (opcional)

Em **Integrações → Webhooks → ⋮ → Mandar a Compra à Meta**, em cada checkout.

Se o seu checkout **já** dispara a Compra no pixel, deixe desligado nele, ou a Meta conta a venda duas vezes. Ligue onde o checkout não manda nada, ou onde você quer a Compra pelo servidor, com as UTMs.

---

## 6. Conexões pela tela (Integrações)

### Anúncios da Meta

Em **Integrações → Anúncios**:

- **Adicionar perfil:** cole o token de um usuário do sistema (parte 1). Tem mais de um Business Manager? Adicione um perfil para cada.
- Cada perfil mostra as contas de anúncio, agrupadas por BM. Ligue e desligue conta por conta, ou use **Ativar todas**. Salva na hora.

### Entrar com Facebook (opcional, no lugar do token)

Para ter o botão **Entrar com Facebook** (sem colar token):

1. Em https://developers.facebook.com/apps, abra o seu app (tipo "Empresa") e adicione o produto **Login do Facebook**.
2. Em **Login do Facebook → Configurações → URIs de redirecionamento do OAuth válidos**, ponha `https://SEU-BATFY/conector/meta/volta`.
3. Em **Configurações do app → Básico**, copie o **ID do app** e a **Chave secreta** e grave no Batfy:
   ```bash
   npx wrangler secret put META_APP_ID
   npx wrangler secret put META_APP_SECRET
   ```
4. `npm run publicar`. O botão aparece em Integrações → Anúncios.

O acesso dado pelo Facebook vale 60 dias. A tela avisa quando estiver perto de vencer: é só clicar em **Entrar com Facebook** de novo. Com o app no modo de desenvolvimento, só quem tem função no app consegue entrar (você). Para outras pessoas, a Meta pede a verificação da empresa e a análise do app.

### Pixel

Em **Integrações → Pixel**, cadastre o ID do pixel e o token da API de Conversões (Gerenciador de Eventos → Configurações → Gerar token de acesso). O Batfy confere na Meta antes de salvar.

### WhatsApp (pelo Zernio)

1. Crie a conta em https://zernio.com, gere a chave da API e grave no Batfy:
   ```bash
   npx wrangler secret put ZERNIO_API_KEY
   ```
   Depois `npm run publicar`.
2. Em **Integrações → WhatsApp**, escolha **Continuo usando o app WhatsApp Business no celular** (recomendado) ou **Número novo, só na API**, e clique em **Conectar WhatsApp**. A janela oficial da Meta abre: entre com o Facebook, escolha a empresa e o número, e volte já conectado.
3. No painel do Zernio, na tela **Conversions** do número, ligue o conjunto de dados (pixel) da Meta. É por ali que a venda chega à Meta.
4. Ligue **Mandar a Compra à Meta** no webhook do checkout (parte 5). A venda paga com o mesmo telefone da conversa que veio do anúncio vai à Meta pelo WhatsApp.

A tela mostra as conversas recebidas, quantas vieram de anúncio e quantas vendas foram para a Meta.

---

## 7. Dia a dia

| Para | Faça |
|---|---|
| Atualizar o gasto agora | Integrações → Anúncios → **Ler agora**. Para trazer histórico, escolha a data em "Desde". |
| Ver o que está chegando | Painel → **Eventos** |
| Ver os erros ao vivo | `npm run logs` |
| Rodar os testes | `npm test` |
| Publicar depois de mudar o código | `npm run publicar` |
| Usar um domínio seu | Cloudflare → Workers → o seu Worker → **Domínios e rotas** → Adicionar domínio |

### Configurações (em `wrangler.jsonc`, depois `npm run publicar`)

| Nome | O que faz |
|---|---|
| `PIXEL_ID` | Pixel que recebe a Compra |
| `META_CONTAS` | Só estas contas de anúncio, separadas por vírgula, sem o `act_`. Vazio = todas que o token enxerga. |
| `RASTREIO_VALOR_DA_COMPRA` | `total` (padrão) ou `comissao`: o valor que vai na Compra |
| `RASTREIO_IMPOSTO_PCT` | Imposto, em % do faturamento, usado no lucro |
| `TEST_EVENT_CODE` | Código de teste do Gerenciador de Eventos (deixe vazio em produção) |

Os segredos ficam na Cloudflare, nunca no código. Para trocar um deles: `npx wrangler secret put NOME`.

| Segredo | O que é |
|---|---|
| `PAINEL_TOKEN` | Senha do painel |
| `META_ADS_TOKEN` | Token que lê o gasto (e pausa/orça, se tiver ads_management) |
| `META_TOKEN` | Token que manda a Compra ao pixel (pode ser o mesmo) |
| `META_APP_ID` e `META_APP_SECRET` | App da Meta, para o botão Entrar com Facebook (opcional) |
| `ZERNIO_API_KEY` | Chave do Zernio, para o WhatsApp (opcional) |

Tokens, perfis e pixel cadastrados pela tela ficam guardados no banco do seu Batfy e valem por cima desses segredos.

Vários Batfy usando um app da Meta e uma conta do Zernio só (avançado): o Batfy que tem as chaves vira o "central". Nele, `CONECTOR_DESTINOS` (endereços dos outros, separados por vírgula) e `CONECTOR_CLIENTES` (`endereço=segredo, …`). Nos outros, `CONECTOR_URL` (endereço do central) e `CONECTOR_SEGREDO` (o segredo dele).

---

## 8. Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| Integrações → Anúncios mostra "Erro na leitura" | O token venceu ou perdeu acesso à conta. Gere outro (parte 1) e adicione o perfil de novo pela tela (ou `npx wrangler secret put META_ADS_TOKEN`). |
| Gasto zerado | O token não tem a conta de anúncio atribuída (parte 1, passo 2), ou `META_CONTAS` está com o número errado. |
| Venda chega, mas sem campanha | A página não tem o script (parte 4), ou o anúncio não tem os parâmetros de URL. |
| Webhook responde 401 | A chave no Batfy é diferente da chave na plataforma. Apague a integração e crie de novo com a chave certa. |
| Perfil diz "acesso vence em…" | O acesso do Entrar com Facebook dura 60 dias. Clique em Entrar com Facebook de novo. |
| WhatsApp conectado, mas nenhuma venda vai à Meta | Falta ligar o pixel na tela Conversions do Zernio, ou o "Mandar a Compra à Meta" no webhook do checkout, ou o telefone da compra é diferente do da conversa. |
| Painel dá "Não encontrado" | O endereço está sem a senha certa. Ela está em `.batfy-painel.txt`. |

