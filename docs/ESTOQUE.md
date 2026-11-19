# Estoque por componentes e prazo do Pix

## Configurar na área do dono

1. Abra `/dono`, entre com a chave do dono e escolha **Estoque**.
2. Para cada bebida/item físico, abra **Contar ou repor estoque**, informe a
   contagem e o motivo. Exemplo: Água, 100, “Carga inicial da festa”.
3. Para cada combo, abra **Configurar composição**. Exemplo: 1 vodka e
   2 energéticos por combo. Os componentes precisam ter contagem cadastrada.
4. Confira saldos e movimentações. A pausa manual e a exclusão bloqueiam novas
   compras, inclusive de combos que usam aquele componente.

Produtos com contagem nula e combos sem composição continuam **sem controle**
durante a implantação. Configure todos antes da operação. A interface não
permite voltar ao modo sem controle. Quantidades são inteiras, um combo não
pode conter outro combo e cada componente deve aparecer uma vez.

Na primeira contagem, exclua mercadoria já vendida antes desta implantação,
inclusive pedidos pagos que aguardam retirada. Concilie cobranças antigas no
Mercado Pago antes de cadastrar saldos. A API bloqueia ativação quando encontra
pagamentos sem reserva ainda preparados, pendentes ou incertos, ou cobranças
legadas conhecidas ainda abertas. Cobranças históricas sem ID conhecido exigem
conferência manual no provedor; não são apagadas nem presumidas canceladas.

## Saldo, reserva e venda

**Em estoque** é o saldo ainda não vendido e inclui reservas. **Livre para
vender** = saldo menos reservas. Se há 100 águas e 3 reservadas, o livre é 97.
Ao pagar essas 3, o saldo passa a 97 e a reserva a zero. Ao cancelar a cobrança,
o saldo continua 100 e a reserva volta a zero.

Contagens são absolutas: para repor 20 unidades sobre saldo 80, informe 100.
Inclua as reservas existentes; a contagem não pode ser menor que elas. Exige
motivo e versão atual, para impedir que vendas concorrentes sejam sobrescritas.
Após conflito, confira os novos saldos antes de salvar novamente.

Carrinho e criação do pedido não reservam. A API verifica novamente e reserva
todos os componentes na primeira tentativa de pagamento, antes da chamada ao
Mercado Pago. Bebidas avulsas e combos compartilham o mesmo saldo.

| Evento | Resultado |
| --- | --- |
| Iniciar pagamento | Reserva todos os componentes, ou nenhum. |
| Aprovação `processed` + `accredited` | Converte a reserva em venda uma vez. |
| Recusa, cancelamento ou expiração confirmados | Libera a reserva uma vez. |
| Timeout, conflito ou resposta divergente | Preserva a reserva até conciliação. |
| Retirada | Registra a entrega, sem baixar novamente. |
| Reembolso após venda | Não repõe mercadoria automaticamente. |

Uma recusa inicial de validação 400/422 libera a tentativa nova; o mesmo erro
após timeout mantém a reserva, pois pode existir cobrança anterior. Webhooks
repetidos não duplicam movimentos. A composição usada na reserva fica salva:
editar o combo depois não altera pagamentos iniciados. Categoria de produto
com estoque/composição não pode ser alterada; cadastre outro produto.

Escritas usam trava transacional PostgreSQL na ordem pedido → estoque →
produtos. Administração não trava pedidos. Chamadas ao MP ficam fora da trava
geral de estoque. O banco impede saldo negativo e reserva maior que o saldo.

## Visibilidade do cliente

`GET /cardapio` acrescenta somente `estoque_baixo` e `esgotado`. Não retorna
saldos, reservas ou composição. O aviso **Últimas unidades!** aparece de 1 a
**20 livres**; acima disso não há contador. Com zero, mostra **Esgotado**,
bloqueia adicionar e permite remover do carrinho. Para combos vale o menor
número de combos completos permitido pelos componentes.

O item esgotado permanece visível, com cartão e foto acinzentados e indicação
“Esgotado”. Zerar o saldo não altera a disponibilidade manual do dono. Uma
reposição ou liberação de reserva restaura o visual na próxima atualização do
cardápio. A pausa manual continua ocultando o produto.

A disponibilidade atualiza a cada 30 segundos com a página visível. A API
sempre verifica novamente. O limite continua em **10 unidades totais por
pedido**; um combo conta como uma unidade nesse limite.

## Pix: 6 minutos após gerar

Pix novo ganha `pix_limite_em`, baseado na data de criação retornada pelo MP
(UTC). Se ausente/inválida, usa a primeira resposta com QR. Reabrir a página
ou receber outro webhook não reinicia o prazo. Cartão não recebe esse limite;
cobranças anteriores não ganham prazo retroativo.

**O Mercado Pago exige `expiration_time` de Pix de pelo menos 30 minutos.**
O payload mantém `PT30M`; `PT6M` seria inválido. A regra do SUPBAR funciona assim:

1. O cronômetro oculta QR/copia-e-cola após 6 minutos e pede para não pagar.
2. O backend consulta a order e solicita `POST /v1/orders/{id}/cancel` se ela
   continuar `created` ou `action_required`, com chave idempotente estável.
3. Consulta novamente. Só estado terminal confirmado libera a reserva e permite
   outro Pix. Se o pagamento venceu a corrida e foi aprovado, vira venda.
4. Falha de cancelamento mantém a reserva até nova confirmação. Se já estiver
   processando, acompanha o desfecho sem devolver as unidades antecipadamente.

O prazo da interface **não invalida sozinho um código já copiado no banco**.
O cancelamento efetivo pode ocorrer depois dos 6 minutos por filas, falhas ou
API suspensa. Aprovação inesperada após reserva já liberada exige conferência;
não emite retirada automaticamente.

## Conciliação e hospedagem

O processo inicia com a API, em ciclos de 10 segundos e lotes de até 20 orders
conhecidas, priorizando Pix vencido, com até quatro consultas simultâneas.
Consultas normais têm intervalo mínimo de 45 segundos; Pix vencido pode ser
rechecado no próximo ciclo. Processos cooperam com `SKIP LOCKED`, e pedido e
idempotência protegem os efeitos. Não depende de manter o navegador aberto.

**Só funciona enquanto a API está ativa.** A suspensão do Render gratuito
atrasa cancelamentos. Para a festa, use instância que permaneça ativa. Não há
garantia de cancelamento bancário exatamente no segundo 360. O padrão é
`ESTOQUE_RECONCILIACAO_ATIVA=1`; `0` desliga para testes. Consulta manual do
pagamento depois do prazo também solicita a conciliação.

**Sincronizar pagamentos** agenda verificação; atualize os saldos depois.
“Solicitado” não significa que todas as reservas foram liberadas.
Em **Pagamentos pendentes**, tentativa sem `order_id` pode indicar resposta
perdida. Localize no MP a referência `supbar-PEDIDO-TENTATIVA` e informe o ID.
**Conferir cobrança** valida ID, referência e valor consultados no provedor.
Uma cobrança de outro pedido não é aceita. Se não localizar, investigue os
logs e a situação no provedor. Não há liberação cega baseada no tempo.

As rotas antigas `/pedido/{id}/pix` e `/checkout` não criam novas cobranças,
para evitar pagamento sem reserva; cobranças já vinculadas seguem consultáveis.
O checkout atual `/pagamento` inicia pagamentos novos.

## Banco e histórico

Use **Pesquisar no estoque** para encontrar produtos pelo nome, sem diferenciar
acentos ou maiúsculas. A busca filtra os cartões exibidos; a composição dos
combos continua oferecendo todos os componentes cadastrados.

Em **Movimentações**, filtre por nome do produto e tipo, depois escolha
**Filtrar movimentações**. A pesquisa consulta o histórico completo, inclusive
nomes registrados antes de renomear/excluir um produto, e preserva os filtros
ao carregar páginas anteriores ou atualizar os saldos. **Limpar filtros**
retorna ao histórico geral.

Cada tipo tem uma etiqueta com bloco colorido e texto: azul para contagem,
roxo para composição, laranja para reserva, azul-petróleo para liberação e
verde para venda. Os nomes permitem identificar o tipo sem depender da cor.

A inicialização adiciona campos e tabelas `componentes_combo` e
`movimentos_estoque` sem apagar pedidos, imagens ou produtos, e pode se repetir.
Não há novas dependências ou credenciais. O histórico inclui produto, variações
de saldo/reserva, saldos posteriores, motivo, horário, pedido e tentativa.
Ajustes exigem a chave do dono e são registrados como “Contagem do dono”;
uma chave compartilhada não identifica uma pessoa específica. Não expõe CPF/e-mail.

## Testes automatizados

Gateway sempre simulado. Execute os arquivos Python em processos separados,
pois isolam `src.database` por módulo.

```bash
python -m unittest discover -s tests -p test_estoque.py -v
python -m unittest discover -s tests -p test_checkout_transparente.py -v
python -m unittest discover -s tests -p test_limite_pedido.py -v
python -m unittest discover -s tests -p test_retiradas.py -v
python -m unittest discover -s tests -p test_imagens.py -v
cd frontend
npm run lint
npm test
npm run build
npm run test:e2e
```

Para concorrência e migração com PostgreSQL **descartável local**:

```bash
docker run --detach --rm --name supbar-stock-test \
  -e POSTGRES_PASSWORD=estoque-local-only -e POSTGRES_DB=supbar_stock_test \
  -p 127.0.0.1:55442:5432 postgres:17-alpine
# Aguarde o banco aceitar conexões.
ESTOQUE_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_estoque.py -v
docker stop supbar-stock-test
```

A URL do teste é fixa em localhost; esse banco é apagado/recriado pelos testes.

## Conferência após o deploy

1. Configure 25 águas: sem contador no cliente. Conte 20: “Últimas unidades!”.
   Conte zero: esgotado, sem permitir adicionar.
2. Configure 10 vodkas, 12 energéticos e combo de 1 vodka + 2 energéticos.
   Gere pagamento de 2 combos + 3 energéticos: reserva 2 vodkas + 7 energéticos.
   Após aprovação, esses saldos caem uma única vez; retirada não baixa novamente.
3. Gere Pix **pendente** e não pague: em 6 minutos, some o código da tela.
   Após cancelamento confirmado no MP, a reserva retorna. Recarregar não reinicia.
4. Confira histórico, restrição de acesso e layout no celular/desktop.

Pix de teste `APRO` pode aprovar automaticamente; não sobra uma cobrança pendente
para aguardar. Para homologar cancelamento real, use cobrança que permaneça
pendente no provedor. Gerar QR em produção, sem pagá-lo, não debita o comprador.
Os testes simulados cobrem falha de cancelamento e aprovação simultânea, mas não
substituem conferir esse fluxo com o Mercado Pago antes do evento.

Referências oficiais:

- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix
- https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/cancel-order/post
