# Dashboard de vendas por festa

Na área autenticada `/dono`, a aba **Dashboard** reúne início, agendamento, encerramento e histórico. Segue os tokens azul e branco do cardápio. O módulo é carregado apenas ao abrir a aba e não adiciona biblioteca de gráficos.

## Uso

1. Clique em **Nova festa**, informe um nome e escolha **Começar agora** ou **Escolher data**.
2. Uma data passada recupera pagamentos desde aquele instante; uma futura mantém os indicadores ocultos até o início. A interface usa o fuso do aparelho, envia uma data com fuso e o servidor armazena UTC.
3. Ao iniciar, acompanhe vendas brutas confirmadas, pedidos pagos, ticket médio, itens vendidos, retiradas pendentes, evolução por horário, dez produtos mais vendidos e meios de pagamento.
4. **Encerrar festa** pede confirmação e fixa o fim do período. O resumo permanece no histórico. Encerrar a festa encerra a contagem; cardápio, checkout e retiradas continuam funcionando.
5. Agendamentos futuros podem ser editados ou cancelados. Períodos iniciados e encerrados não permitem mudar o início. Cancelamentos permanecem no histórico, sem indicadores.

Há apenas uma festa aberta ou agendada por vez. A próxima pode começar no instante em que a anterior terminou, mas não sobrepor um período encerrado. O histórico é paginado em vinte festas.

O estado é calculado no servidor, sem cron ou necessidade de deixar o navegador aberto. O dashboard consulta a cada quinze segundos enquanto a aba está visível, ao voltar para a aba e pelo botão **Atualizar**. Se houver falha, mantém os últimos valores identificados como desatualizados. Um `401` usa o encerramento de sessão já existente.

## O que os números representam

- Só entram pedidos com `status_pagamento = pago` e `pago_em` dentro de **início inclusive / fim exclusivo**. Para a festa em andamento, o fim da consulta é o horário atual do servidor. Não se usa a criação do pedido nem a data da retirada.
- Um pedido criado antes da festa e pago dentro dela entra. Um pedido criado durante a festa e pago depois do encerramento fica fora dela. Não é atribuída venda a períodos entre festas.
- **Vendas confirmadas** soma `Pedido.total`; não representa lucro, saldo disponível no Mercado Pago ou repasse. Não desconta taxas ou custos. Ticket médio divide esse total pelos pedidos pagos, com duas casas decimais.
- Itens vendidos soma quantidades das linhas; um combo conta como uma unidade do combo. O ranking usa `ItemPedido.preco_unitario`, preservando os preços da compra e produtos excluídos. Os nomes vêm do cadastro atual, pois o modelo existente não armazena uma cópia do nome na venda.
- Meios de pagamento usam a tentativa paga mais recente, sem multiplicar o pedido por suas tentativas. Pagamentos legados sem essa informação aparecem como **Não informado / legado**.
- O histórico consulta o estado atual dos pedidos dentro do período fixado. Não é um fechamento contábil imutável; retiradas posteriores atualizam seus respectivos indicadores. O recurso não implementa nem altera a conciliação de estornos ou chargebacks.
- As agregações executam no banco, com leitura consistente em `REPEATABLE READ` no PostgreSQL. O gráfico tem no máximo 48 intervalos, com tabela acessível dos valores. A API não devolve documento, e-mail ou identidade dos compradores.

## API adicionada

Todas as rotas exigem a autenticação existente do dono (`Authorization: Bearer` na interface, com suporte à chave legada no servidor). Respostas têm `Cache-Control: no-store`. Não há prévia pública com dados reais.

| Método e rota | Corpo / função |
| --- | --- |
| `GET /dono/festas?pagina=1&limite=20` | `{festas, aberta, pagina, total, tem_proxima, servidor_agora}`; limite máximo 50 |
| `POST /dono/festas` | `{id: UUID, nome, inicio_em: ISO com fuso ou null}`; `null` usa agora do servidor; retorna festa, status 201 |
| `GET /dono/festas/{id}/dashboard` | `{festa, servidor_agora, resumo, por_horario, produtos, pagamentos}` |
| `POST /dono/festas/{id}/editar` | `{nome, inicio_em: ISO com fuso, versao}`; somente agendamento ainda não iniciado |
| `POST /dono/festas/{id}/encerrar` | Sem corpo; fixa o encerramento agora |
| `POST /dono/festas/{id}/cancelar` | Sem corpo; somente agendamento ainda não iniciado |

Festa: `{id, nome, inicio_em, fim_em, estado, versao}`. Estados: `agendada`, `em_andamento`, `encerrada`, `cancelada`. Antes do início ou após cancelamento, `resumo` é `null` e os três arrays de indicadores ficam vazios.

A criação exige UUID estável do cliente e mantém o fingerprint do corpo original. Repetir o mesmo UUID e corpo retorna a festa sem criar outra ou alterar o horário. Um corpo diferente recebe `409`. Encerrar e cancelar também são idempotentes. A edição exige a versão atual. Uma trava transacional serializa alterações no PostgreSQL, impedindo duas festas abertas em requisições simultâneas.

Em resposta perdida, o frontend consulta a festa conhecida antes de oferecer outra tentativa. Se não conseguir conferir, mantém os dados e o UUID da tentativa; não reenvia automaticamente. Durante a gravação, bloqueia fechar o diálogo, trocar de seção ou sair.

## Publicação

Esta funcionalidade inclui **frontend e rotas novas do backend**. Publique o backend desta versão antes de disponibilizar a aba no frontend. A origem continua sendo `VITE_API_URL=https://supbar.onrender.com`, sem mudar os contratos de pagamento, estoque, autenticação ou retirada.

O inicializador existente cria a tabela `festas_vendas` e o índice parcial `ix_pedidos_dashboard_pago` sobre `pedidos(pago_em)`, preservando registros anteriores. A inicialização repetida é idempotente. A criação inicial do índice pode precisar de uma janela operacional se a tabela de pedidos for grande. Não há nova variável, credencial, dependência ou serviço agendador.

## Validação

- `tests/test_festas.py`: ciclo completo, agendamento, cálculo monetário, limites temporais, autenticação, preços históricos, idempotência, paginação e concorrência real com PostgreSQL.
- `tests/test_festas_startup.py`: inicialização aditiva repetida, conservação da festa criada, índice e registro das rotas no aplicativo completo.
- `frontend/e2e/dashboard.spec.js`: telas autenticadas, início, agendamento e fuso, ativação automática, encerramento, histórico, resposta perdida, recuperação de conexão, sessão expirada, paginação e controles em 320 px.

No frontend, execute `npm test`, `npm run lint`, `npm run build` e `npm run test:e2e`. A verificação adicional em Firefox usa `npm run test:e2e -- --config=playwright.dashboard.config.js`, com desktop e janela estreita; isso não substitui um teste em celular físico.

Os testes usam produtos e credenciais fictícios; nenhuma chamada é enviada ao Mercado Pago. `FESTAS_TEST_POSTGRES=1` restringe esses testes ao banco descartável `supbar_festas_test` em `127.0.0.1:55445`, que deve ser criado exclusivamente para os testes. Sem essa variável, os testes de serviço usam SQLite e omitem a concorrência e a inicialização PostgreSQL. Execute os arquivos de testes Python separadamente, pois os testes existentes substituem módulos de banco e configuração.

Validação desta entrega: 16 testes do serviço/rotas e 1 de inicialização no PostgreSQL, 69 testes unitários do frontend, 212 e2e no Chromium (desktop e celular) e 22 e2e adicionais do dashboard no Firefox (desktop e janela estreita). As regressões isoladas de checkout, autenticação, estoque e limite de pedidos somam 68 aprovações e 8 casos exclusivos de PostgreSQL omitidos nessa rodada de regressão; a concorrência nova do dashboard foi executada no PostgreSQL. Lint e build concluídos; o build mantém um aviso para o bundle principal acima de 500 kB. O dashboard fica em um chunk separado de cerca de 16 kB antes de gzip.

Capturas de desktop e celular: [painel ativo](../frontend/docs/capturas/dashboard-ativo-desktop.png), [painel no celular](../frontend/docs/capturas/dashboard-ativo-mobile.png), [agendamento](../frontend/docs/capturas/dashboard-agendado-desktop.png) e [histórico](../frontend/docs/capturas/dashboard-historico-desktop.png). Os valores das capturas são simulados nos testes; o dashboard autenticado usa a API real.

Possíveis próximas melhorias: comparação entre festas, exportação CSV e metas por festa. Lucro líquido exigiria cadastrar custos e integrar taxas reais antes de exibir esse indicador.
