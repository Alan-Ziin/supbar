# Regras de pedido e planejamento do estoque

## Limite do pedido: implementado

Cada pedido novo aceita no máximo **10 unidades no total**, somando todos os
produtos. Um combo conta como uma unidade nesse limite. Exemplo: 6 cervejas e
4 águas completam o pedido; uma décima primeira unidade é recusada pela API.

O limite vale no cardápio, no detalhe e no carrinho. O servidor valida a soma
antes de consultar ou gravar o banco. Carrinhos antigos são ajustados ao
restaurar; pedidos já criados preservam seus itens e valores.

## Controle de estoque: próxima etapa, ainda não implementada

Hoje o produto tem somente o controle manual disponível/indisponível. As regras
abaixo foram definidas para a implementação do estoque, não são funcionalidades
ativas por causa desta alteração de limite.

- O dono informa o estoque real das bebidas e demais componentes.
- Cada combo tem uma composição cadastrada. Exemplo: 1 vodka + 2 energéticos.
  Uma venda desse combo usa essas unidades do mesmo estoque das bebidas avulsas.
- A quantidade exata aparece apenas para o dono. A API pública deverá retornar
  a situação de disponibilidade, sem expor contadores internos.
- O cliente vê **Últimas unidades!** quando houver de 1 a **20 unidades livres**.
  Com zero, o item aparece esgotado e não pode iniciar uma nova compra.
- Para combos, a disponibilidade é limitada pelo componente que permitir menos
  combos completos. Reservas de bebidas avulsas e de outros combos entram nessa conta.
- A pausa manual do dono continua valendo mesmo quando houver estoque.

## Reserva e venda

O carrinho não reserva mercadoria. A reserva será criada no backend ao iniciar
o pagamento, antes de gerar a cobrança, com travas e movimentações persistidas.
As reservas de componentes de um combo devem ser feitas juntas ou nenhuma delas.

| Evento | Comportamento planejado |
| --- | --- |
| Início do pagamento | Reservar as unidades e reduzir o saldo livre. |
| Pagamento confirmado | Converter a reserva em venda uma única vez. |
| Cobrança recusada, cancelada ou expirada | Liberar a reserva uma única vez, após confirmar esse estado no Mercado Pago. |
| Timeout ou resposta incerta | Manter a reserva até consultar e reconciliar a cobrança. |
| Retirada | Registrar a entrega, sem descontar o estoque novamente. |

Um cronômetro local sozinho não pode liberar a reserva enquanto o pagamento
ainda puder ser concluído. A conciliação precisa ocorrer no backend, inclusive
quando o cliente fechar a página. Webhooks repetidos não podem duplicar baixa
ou devolução. Reembolso de pedido já pago exige uma regra própria de reposição;
produto entregue ou consumido não volta ao estoque apenas por haver reembolso.

O histórico de movimentações deverá indicar produto, quantidade, motivo, pedido,
pagamento e responsável por ajustes manuais. Na ativação do controle, será
necessário conferir cobranças antigas ainda abertas para não ignorar vendas
que possam ser aprovadas depois da contagem inicial.
