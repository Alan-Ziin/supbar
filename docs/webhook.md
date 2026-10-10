# Checkout Pro pela Orders API

O cliente cria o pedido, toca em **Pagar no Mercado Pago** e acessa o checkout
hospedado. O backend cria `POST /v1/orders` com `processing_mode="manual"` e
`capture_mode="automatic"`, e o React abre o `checkout_url` retornado.
O preço vem do pedido salvo, calculado pelo servidor.

Esta integração segue o [exemplo oficial de Checkout Pro/Orders](https://github.com/mercadopago/sdk-nodejs/blob/59a1f91e7c072cbda4e394267b24e7383ea3b1f3/src/examples/order/createCheckoutPro.ts).
Não usa a API de Preferências. A migração adiciona campos ao PostgreSQL,
preservando clientes, cardápio, pagamentos e retiradas existentes.

## Configuração no Render

No **serviço do backend**, configure:

| Variável | Valor |
| --- | --- |
| `FRONTEND_URL` | `https://supbar-web.onrender.com` |
| `MP_ACCESS_TOKEN` | Access Token de teste da aplicação nova |
| `MP_WEBHOOK_SECRET` | Assinatura secreta das notificações dessa aplicação |
| `MP_MODO_TESTE` | `1` durante os testes do Pix legado |

Mantenha as variáveis `DB_*` e `BAR_API_KEY`. O checkout hospedado coleta os
dados do comprador; `MP_EMAIL_PAGADOR` e `APRO` pertencem ao Pix legado.
No Checkout Pro, o token determina o ambiente; `MP_MODO_TESTE` não transforma
um token de produção em token de teste nem aprova automaticamente uma compra.
Não salve credenciais no Git nem coloque tokens no frontend.

O frontend mantém o encaminhamento `/api/*` para
`https://supbar.onrender.com/*` já configurado no Render.

## Configuração no Mercado Pago

1. Na aplicação nova, escolha **Checkout Pro** e **Orders API**.
2. Em notificações, selecione **Order (Mercado Pago)**.
3. Em **URL para teste**, informe:
   `https://supbar.onrender.com/webhooks/mercadopago`.
4. Salve e copie a assinatura secreta para `MP_WEBHOOK_SECRET` do backend.
   Token e assinatura devem pertencer à mesma aplicação.
5. Aguarde backend e frontend ficarem **Live** e crie **um pedido novo**.
   Pedidos com Pix já gerado continuam no fluxo antigo; não trocam de modalidade.

Use o comprador/conta de teste e os meios de pagamento de teste disponibilizados
pelo Mercado Pago. No checkout hospedado, o antigo `APRO` não aprova o Pix.
Valide o meio de pagamento disponível no sandbox antes de usar dinheiro real.

## Aprovação e retorno

- O webhook valida HMAC-SHA256 e consulta `GET /v1/orders/{id}` com o token do
  backend. Status e valores enviados no corpo da notificação não aprovam pedidos.
- Para Checkout Pro, exige a mesma ordem salva, a referência UUID do pedido,
  `status="processed"`, `status_detail="accredited"`, moeda `BRL`, valor total
  e valor recebido iguais ao total calculado pelo servidor.
- Ao voltar ao aplicativo, ocorre **uma consulta** de confirmação. O cliente
  também pode tocar em **Verificar pagamento**. Nenhum status da URL aprova pedidos.
- O React consulta os pedidos no próprio backend a cada cinco segundos.
  Foi removida a consulta automática ao Mercado Pago a cada quatro segundos.
- Webhook e confirmação usam a mesma trava do PostgreSQL. Reentregas não
  trocam o QR nem o horário de aprovação; a retirada continua permitida uma vez.
- A referência e a chave de idempotência persistem antes da chamada externa.
  Reabrir um checkout salvo consulta a mesma ordem, sem criar outra.
- Segredo ausente retorna 503; assinatura inválida, 401; falha no Mercado Pago,
  502. Notificação anterior à gravação da ordem retorna 503 para permitir reentrega.

O manifesto HMAC é `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`. Confere o
ID original, conforme o [validador do SDK oficial](https://github.com/mercadopago/sdk-nodejs/blob/59a1f91e7c072cbda4e394267b24e7383ea3b1f3/src/utils/webhook/index.ts),
e também o ID normalizado para minúsculas. Os dois formatos exigem uma assinatura
válida com o segredo configurado. O ID da consulta autenticada permanece original.
O log de aprovação informa `formato_id=original` ou `formato_id=minusculas`.
A query e os headers devem conter um único ID e uma única assinatura.
O ID do corpo deve coincidir com o ID assinado. Os logs não exibem tokens,
assinaturas recebidas ou chave secreta.

## Teste no Render

1. Crie um pedido novo e abra **Pagar no Mercado Pago**.
2. Complete um pagamento de teste e volte ao aplicativo no mesmo navegador.
3. Confira o QR de retirada e tente retirá-lo duas vezes: a segunda deve retornar 409.
4. Nos logs, `Webhook verificado: pedido=... pago=True alterado=True` comprova
   aprovação pelo webhook. `alterado=False` indica que aquela entrega não mudou
   o pedido, por exemplo porque outra entrega ou a consulta já confirmou.
5. `Pagamento confirmado: pedido=... via=consulta_checkout` identifica aprovação
   pela consulta de retorno/manual. Um simples HTTP 200 não distingue os caminhos.

A validação de uma entrega **automática** é necessária: o simulador manual e
os testes locais não comprovam a aceitação das notificações reais. Criar outra
aplicação também não comprova que a divergência HMAC anterior foi resolvida.
Depois de validar a aplicação nova, revogue as credenciais antigas expostas.

## Testes locais

```bash
venv/bin/pip install -r requirements-dev.txt
venv/bin/python -m unittest discover -s tests -v
cd frontend
./node_modules/.bin/eslint src/MeusPedidos.jsx
npm run build
```

Os testes criam e removem bancos PostgreSQL isolados. Padrões: host `127.0.0.1`,
porta `5432`, usuário `supbar` com permissão para criar bancos.
Configure `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER` e `TEST_DB_PASSWORD`
para ajustar esses valores. Todas as chamadas ao Mercado Pago são simuladas.
