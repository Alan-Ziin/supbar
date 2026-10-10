# Pix e webhook

## Render / Mercado Pago

- Configure `MP_ACCESS_TOKEN` e `MP_WEBHOOK_SECRET` somente no backend do Render.
- Para sandbox, mantenha `MP_MODO_TESTE=1` e o e-mail de teste em `MP_EMAIL_PAGADOR`.
- No painel do Mercado Pago, selecione **Order (Mercado Pago)** e a URL de teste
  `https://supbar.onrender.com/webhooks/mercadopago`.
- Envie as alterações ao GitHub e aguarde o deploy da API e do Static Site.
- Gere um novo pedido e Pix. Confira a atualização para pago e o QR de retirada.
- O simulador verifica a entrega; seu ID fictício pode resultar em 502 ao consultar
  a Orders API. A validação completa precisa de uma order verdadeira do sandbox.

## Comportamento

- `data.id` da query da URL, `x-request-id` e `ts` de `x-signature` formam o manifesto
  HMAC-SHA256. A assinatura é comparada usando `MP_WEBHOOK_SECRET`.
- O manifesto preserva as maiúsculas/minúsculas de `data.id`, conforme o
  [validador do SDK oficial](https://github.com/mercadopago/sdk-nodejs/blob/59a1f91e7c072cbda4e394267b24e7383ea3b1f3/src/utils/webhook/index.ts).
- O backend consulta a Orders API autenticada: nunca usa o status ou o valor do
  corpo da notificação para liberar um pedido.
- Confirmação exige ID da ordem, referência do pedido, status `processed` e
  `total_amount` igual ao total calculado no banco.
- Notificações repetidas preservam o código e horário da aprovação; a trava do
  PostgreSQL impede duas aprovações simultâneas de gerarem códigos diferentes.
- Falhas temporárias retornam 502/503 para permitir nova entrega do Mercado Pago.
- A criação do Pix reutiliza a ordem existente. Se a própria resposta autenticada
  de criação já vier processada (sandbox), aplica as mesmas verificações.
- O React continua lendo os pedidos do banco a cada 5 segundos. O botão
  **Verificar pagamento** chama `confirmar-pagamento` por solicitação do cliente:
  consulta a Orders API autenticada, valida proprietário, ordem, valor, referência
  e status antes de aprovar. Usa a mesma trava e verificações do webhook.
  Não há consulta automática ao Mercado Pago a cada 4 segundos.
- Expiração/reemissão de cobrança é uma etapa futura: ordem existente não é
  substituída automaticamente. Cartão, estorno e preparação de infraestrutura
  para a festa não fazem parte desta alteração.

## Pendência das notificações automáticas no sandbox

As notificações automáticas recebidas no Render continuam com HMAC divergente.
O teste controlado e o simulador do Mercado Pago com uma ordem real passaram;
isso não comprova que a entrega automática está resolvida. Os logs já confirmaram
mesma aplicação, `live_mode=false`, igualdade dos IDs do corpo e query e headers
únicos. As alternativas diagnosticadas de manifesto também não coincidiram.
Não desative a assinatura nem aprove pagamentos com base no corpo recebido.

Para solicitar investigação ao suporte Mercado Pago, envie:

> Orders API, Pix sandbox: `order.processed` automática falha na validação HMAC,
> mas a simulação manual com a mesma order passa. A chave foi renovada, atualizada
> no backend e aceita pelo simulador e por um POST controlado. O manifesto segue
> o SDK oficial (`id:<data.id>;request-id:<x-request-id>;ts:<ts>;`). Os IDs do corpo
> e query coincidem e não há headers duplicados. Favor verificar a chave e o
> manifesto usados nas entregas automáticas. Seguem application_id, order ID,
> horário e x-request-id de uma entrega rejeitada.

Preencha com uma entrega recente, sem incluir tokens, chave secreta ou senhas.
O botão de verificação permite continuar os testes com consulta autenticada;
a liberação automática por webhook ainda precisa de validação real.

## Testes locais

Para investigar HMAC divergente no Render, execute no seu terminal:

```bash
python scripts/diagnosticar_webhook.py
```

Cole a assinatura secreta no prompt oculto (não em comandos, arquivos ou chat).
O script usa somente bibliotecas padrão do Python e envia um evento diagnóstico
assinado que a API ignora após autenticar. Não cria cobranças nem altera pedidos.
HTTP 200 confirma que a chave digitada e o formato são aceitos pelo serviço.
Em HTTP 401, compare o ID enviado com `x-request-id` dos logs: IDs diferentes
indicam alteração por um intermediário; IDs iguais exigem conferir a chave ativa
no backend. O script não testa uma notificação verdadeira do Mercado Pago.

```bash
venv/bin/pip install -r requirements-dev.txt
venv/bin/python -m unittest discover -s tests -v
cd frontend
npm run build
```

Os testes criam e removem um banco isolado `supbar_test_*` no PostgreSQL local;
o usuário precisa poder criar bancos. Padrões: host `127.0.0.1`, porta `5432`,
usuário `supbar`. Para ajustar, use `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`
e `TEST_DB_PASSWORD`. As chamadas ao Mercado Pago são substituídas por respostas
de teste; nenhum pagamento é criado e nenhuma credencial real é necessária.
