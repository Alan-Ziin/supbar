# Regras de pedido e estoque

Implementadas: máximo de **10 unidades por pedido**, estoque dos componentes
dos combos, aviso de **últimas unidades de 1 a 20 livres**, reserva no pagamento
e prazo de **6 minutos depois de gerar um Pix novo**.

Um combo conta como uma unidade no limite do pedido, mas reserva a composição
inteira no estoque. Produtos existentes continuam sem controle até o dono
cadastrar a contagem ou composição.

O [guia de estoque](ESTOQUE.md) explica ativação, saldos, reservas, conciliação
e testes. O cronômetro sozinho não devolve unidades: a liberação depende da
confirmação do estado terminal pelo Mercado Pago.
