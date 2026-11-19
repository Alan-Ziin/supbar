# Checkout Transparente do SUPBAR

A tela `/checkout/{pedido_id}` recebe o pedido já criado e apresenta contato, CPF,
Pix e cartão de crédito à vista. O resumo usa preços gravados no pedido. Não há
boleto nem dados de entrega. O QR de pagamento não é o QR de retirada.

## Instalação e primeiro teste

1. Publique primeiro o backend. A inicialização existente cria a tabela nova
   `tentativas_pagamento` com `Base.metadata.create_all`. Nenhuma tabela antiga
   é apagada. O usuário do PostgreSQL precisa poder criar essa tabela.
2. No Render, adicione `MP_PUBLIC_KEY`, obtida em Mercado Pago Developers → Suas
   integrações → aplicação → Credenciais de teste. Use a Public Key que pertence
   ao mesmo ambiente e aplicação do `MP_ACCESS_TOKEN`.
3. Preserve `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` e a notificação de Orders em
   `/webhooks/mercadopago`. Confira `FRONTEND_URL=https://supbar-blush.vercel.app`.
   `MP_MODO_TESTE=1` só configura o cenário do Pix direto: não converte um Access
   Token de produção em credencial de teste.
4. Publique o frontend na Vercel. `VITE_API_URL` continua apontando para a API do
   Render. Não é necessário colocar a Public Key no build: a API retorna só as
   configurações públicas em `/pagamentos/config`. O Access Token nunca sai do
   backend. O rewrite existente em `frontend/vercel.json` atende `/checkout/71`.
5. Crie um pedido novo no cardápio; vá a Seus pedidos → Pagar pedido. Confira o
   total, preencha e-mail/CPF de teste e gere o Pix. O pagamento fica no SUPBAR.
6. Faça outro pedido e teste cartão com os dados oficiais de teste do Mercado
   Pago e nome de titular correspondente ao cenário, como `APRO`. Confira
   confirmação, QR de retirada e recusa. Nunca use cartão real no sandbox.
7. Atualize a página com Pix pendente; deve restaurar a mesma cobrança. Com
   pagamento confirmado, abra o QR de retirada e faça a entrega com o bartender.

Use credenciais de teste durante essa validação. Credenciais de produção geram
cobranças e taxas reais. Guarde backups antes de alterações no banco de produção.

## Apple Pay

O adaptador usa o SDK oficial (`mp.quickCheckout()`) e envia o token gerado para
Orders. O botão só aparece com configuração completa, domínio correspondente e
um navegador/dispositivo que informa suporte a Apple Pay. A versão inicial
aceita Visa e Mastercard, crédito à vista.

Antes de ativar, conclua a habilitação comercial exigida pelo Mercado Pago, os
certificados de processamento e o registro do domínio Apple. Isso não é realizado
automaticamente pelo código. Siga o fluxo oficial do Mercado Pago, não o da
Pagar.me ou de outro gateway.

No Render, configure os valores públicos resultantes da habilitação:

```dotenv
MP_APPLE_PAY_ENABLED=1
MP_APPLE_MERCHANT_ID=merchant.seu-identificador
MP_APPLE_CERTIFICATE_HASH=hash_publico_retornado_pelo_mercado_pago
```

O domínio é derivado de `FRONTEND_URL`. Hospede o arquivo verdadeiro de
verificação fornecido pela Apple em
`frontend/public/.well-known/apple-developer-merchantid-domain-association`
(ou no nome exato indicado no seu credenciamento). Confira que a URL retorna o
arquivo, não `index.html`, antes de verificar o domínio. Não commite chaves
privadas ou certificados privados. Teste num dispositivo compatível depois da
habilitação; os testes locais usam o SDK simulado e não homologam a carteira.

Sem essas configurações, deixe `MP_APPLE_PAY_ENABLED=0`: Pix e cartão continuam
independentes. Não há botão decorativo de Apple Pay.

## Google Pay — pendência de suporte do provedor

O guia geral do Google permite integrar uma carteira, mas o token precisa de um
processador compatível. Não foi encontrado um contrato oficial de Google Pay web
na Orders API do Mercado Pago, e Mercado Pago não foi encontrado na lista de
gateways da referência Google consultada. Por isso, este código não simula
pagamentos Google Pay nem anuncia esse meio como disponível. O backend rejeita
`metodo=google_pay`. Para completar esse requisito, é preciso que o Mercado Pago
forneça suporte/documentação aplicável ou selecionar outro processador compatível.
A disponibilidade presencial por aproximação não comprova suporte no checkout web.

## Integridade dos pagamentos

- Total e referência são montados no servidor; não se aceita total do navegador.
- Cada tentativa tem UUID, hash dos dados e estado persistidos antes da chamada.
- A linha do pedido é bloqueada no PostgreSQL para serializar cliques concorrentes.
- Só uma tentativa não encerrada é permitida por pedido. Os endpoints legados
  também ficam bloqueados após iniciar o novo fluxo, evitando outra cobrança.
- Após timeout, somente a mesma chave com os mesmos dados pode ser retomada.
  Tokens de cartão ficam em memória durante o envio e não são persistidos pelo
  SUPBAR. O hash permite detectar alterações sem guardar o token. CPF/CNPJ e
  e-mail informados passam a ser persistidos na tentativa para o histórico
  de retiradas, restrito ao dono. Veja [HISTORICO-RETIRADAS.md](HISTORICO-RETIRADAS.md).
- Se a página for fechada com resultado incerto e sem ID externo, o webhook pode
  recuperar a tentativa pela referência `supbar-{pedido_id}-{tentativa_id}`.
  Se o webhook não chegar, é necessária conciliação pelo operador no Mercado Pago
  usando essa referência. Não apague a tentativa nem crie outra cobrança para
  "destravar" antes de confirmar que não houve pagamento. O botão de consulta
  não repete POST de cobrança. Sem uma order identificada, a ausência de resultado
  por si só não prova que o pagamento não foi criado.
- O webhook confere assinatura e busca a order no Mercado Pago. ID, referência,
  valor e estado são verificados antes de liberar a retirada. Reentregas preservam
  o código. A confirmação também pode vir da resposta autenticada da API.
- O polling normal da tela lê o banco; somente a consulta manual busca o provedor.
- Um pedido antigo continua no pagamento anterior, sem criar uma cobrança paralela.

## Verificações automatizadas

Na raiz, após instalar `requirements-dev.txt`:

```powershell
python -m unittest discover -s tests -p test_checkout_transparente.py -v
```

O teste padrão usa SQLite isolado em memória e simula chamadas externas. As duas
verificações de concorrência exigem PostgreSQL temporário: só rode com um banco
DESCARTÁVEL. O teste conecta exclusivamente em localhost:55439, banco
`supbar_checkout_test`, usuário postgres e senha fictícia `unit-local-only`:

```powershell
docker run --rm --name supbar-checkout-postgres -e POSTGRES_PASSWORD=unit-local-only -e POSTGRES_DB=supbar_checkout_test -p 127.0.0.1:55439:5432 -d postgres:17-alpine
# Aguarde o banco ficar pronto.
$env:CHECKOUT_TEST_POSTGRES = "1"
python -m unittest discover -s tests -p test_checkout_transparente.py -v
Remove-Item Env:CHECKOUT_TEST_POSTGRES
docker stop supbar-checkout-postgres
```

No frontend:

```powershell
cd frontend
npm ci
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Os testes de navegador interceptam a API e o SDK, sem enviar cartão, criar
pedidos reais ou cobrar dinheiro. Incluem Pix, cartão, Apple Pay configurado,
retomada de timeout, recarga, configuração ausente e layout desktop/celular.
Isso complementa, mas não substitui, a homologação real no sandbox do provedor.

## Referências oficiais

O controle de estoque e o prazo de 6 minutos para Pix novo estão documentados
em [Estoque e prazo do Pix](ESTOQUE.md). A expiração mínima aceita pelo provedor
continua em 30 minutos; o prazo do SUPBAR dispara solicitação de cancelamento e
só libera estoque após confirmação.

- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/overview
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/cards
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix
- https://www.mercadopago.com.br/developers/pt/docs/apple-pay/overview
- https://www.mercadopago.com.br/developers/pt/docs/apple-pay/attached-model-integration/web-integration
- https://developers.google.com/pay/api/web/reference/request-objects#gateway
