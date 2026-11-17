# Histórico de retiradas

Na área `/dono`, a aba **Retiradas** mostra as entregas confirmadas depois
desta atualização. É possível buscar pelo número do pedido e consultar páginas
mais antigas. A listagem usa CPF/CNPJ mascarado; o dono pode consultar o documento
completo no detalhe. E-mail e documento são os informados no checkout: não são
uma comprovação de identidade de quem retirou nem do titular da conta bancária.

## O que é gravado

- Pedido, valor bruto cobrado (não o líquido após taxas) e ID da order no Mercado Pago.
- Data e hora UTC da retirada, exibidas no fuso do navegador.
- ID, nome completo e login do bartender que confirmou a entrega.
- E-mail e CPF/CNPJ da tentativa de pagamento aprovada vinculada ao pedido.
- Itens e preços unitários registrados no pedido, com os nomes no momento da entrega.

O histórico é um snapshot: mudanças posteriores no cadastro do bartender ou no
produto não reescrevem a entrega. A confirmação e o registro acontecem numa única
transação. A trava do pedido e a restrição única por pedido impedem registros
duplicados. Uma segunda confirmação retorna `409`, preservando autor e horário.
Não há endpoint para editar ou excluir registros. Isso é um histórico de aplicação,
não uma garantia contra alterações feitas diretamente por um administrador do banco.

A chave compartilhada legada continua funcionando e gera a origem `chave_bar`,
sem atribuir a entrega a uma pessoa. Para identificar o funcionário, utilize
`/bartender/login` e a sessão individual. Campos enviados no corpo ou em um
cabeçalho extra não escolhem o autor; o backend usa a sessão autenticada e ativa.

## Dados anteriores à atualização

Não se inventa um histórico retroativo. Pedidos já retirados não ganham um novo
registro. Pagamentos criados antes desta atualização podem não ter e-mail nem
documento salvos; uma retirada futura desses pedidos identifica o bartender,
mas mostra o pagador como não registrado. Não há consulta externa na retirada.

Novas tentativas do checkout transparente passam a guardar e-mail e documento
normalizados antes da chamada ao Mercado Pago. Isso permite conservar os dados
quando a confirmação vem depois, pelo webhook. Apenas a tentativa paga com o ID
externo do pedido fornece os dados da entrega; tentativas recusadas não os substituem.
Tokens de cartão, números de cartão, CVV e tokens de sessão não são gravados no log.

## Acesso e conservação

- `GET /dono/retiradas?pedido_id=123&limite=20&antes_de=456`: listagem paginada.
- `GET /dono/retiradas/{id}`: detalhe, com documento completo.
- Ambas exigem `X-API-Key` do dono e respondem com `Cache-Control: no-store`.
- Cliente, bartender e chave do bar não acessam esse histórico.
- Nenhuma rota pública ou do bartender passa a retornar CPF/CNPJ ou e-mail.
- A tela não grava esses dados em localStorage, sessionStorage ou no console.

Mantenha a chave do dono restrita. Ao operar com clientes reais, inclua essa
finalidade no aviso de privacidade e defina prazo de conservação e acesso aos
registros e backups. Esta alteração não cria uma política automática de expurgo.

O histórico ajuda a analisar uma contestação; não impede pedidos de reembolso,
bloqueios ou decisões do banco/Mercado Pago. Não adiciona processamento de
reembolsos ou sincronização de seus estados. A retirada passa a exigir que o
estado local do pagamento seja `pago`, além de possuir um código válido.

## Banco e deploy

`inicializar_banco()` cria `registros_retirada` e acrescenta três colunas nullable
em `tentativas_pagamento`. A inicialização pode ser repetida e preserva os dados
existentes. Não são necessárias novas variáveis ou dependências. Faça o deploy
do backend e depois do frontend; os caminhos de retirada e suas respostas
continuam iguais.

## Teste manual

1. Crie um pedido novo e pague com Pix/cartão no ambiente de teste.
2. Entre com a conta individual de um bartender e confirme a retirada pelo QR.
3. Entre em `/dono`, abra **Retiradas** e busque o número do pedido.
4. Confira o bartender, valor, e-mail, documento mascarado, itens e horário.
5. Clique **Ver documento completo**, confira e depois **Ocultar documento**.
6. Leia o QR novamente: deve retornar “O pedido já foi retirado”, sem outro log.
7. Saia da área do dono: os dados do histórico não devem permanecer visíveis.

Opcionalmente, execute `testar-historico-retiradas.ps1`, entregue junto da alteração,
para conferir um pedido já retirado sem criar cobrança ou realizar outra entrega.

## Testes automatizados

Use um PostgreSQL **local e descartável**, sem dados reais:

```bash
docker run --rm -d --name supbar-retirada-test -p 127.0.0.1:55440:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=retirada-local-only \
  -e POSTGRES_DB=supbar_retirada_test postgres:17-alpine
RETIRADAS_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_retiradas.py -v
docker stop supbar-retirada-test
```

A suíte recria as tabelas exclusivamente nesse banco local. Testa migração
repetida, acesso, snapshots, rollback, checkout/webhook e duas confirmações
simultâneas. Chamadas ao Mercado Pago são simuladas. O teste do frontend usa
fixtures artificiais e intercepta todas as requisições da API.
