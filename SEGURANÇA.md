# Checklist de segurança (obrigatório antes de qualquer festa real)

## Rotas
- [X] Proteger rotas do bar com chave secreta (header + .env): POST /cardapio, rotas de scan, painel
- [X    ] Remover/bloquear o PATCH /pedido/{id}/pago simulado; trocar por webhook que valida a assinatura do gateway
- [X] Código de retirada: nunca em rota que lista vários clientes; uso único (409 no segundo uso)
- [X] Impedir uso duplo do QR com trava na linha (with_for_update)
- [X] Pedido só vira "pago" depois de consultar a order no Mercado Pago e conferir o valor

## Dados do cliente
- [ ] Servidor calcula preço e total (nunca confiar no que o celular manda)
    - Uma parte completa: o ItemCarrinho só tem item_id e quantidade, e o preço vive no cardápio. Essa parte já vale
    - Em aberto: O servidor calcular e gravar o total do pedido ainda não existe

- [X] Limite máximo de quantidade e de itens por pedido (hoje só existe o mínimo)
- [ ] Limite de requisições (POST /clientes e POST /pedido aceitam spam)

## Configuração
- [ ] Senha forte do banco em produção
- [X] .env fora do Git (conferir com git status antes de cada commit)
- [ ] CORS só com o domínio do app (nunca "*")
- [ ] HTTPS (a câmera do navegador também exige)
- [ ] Desligar /docs em produção
- [ ] Preço em Numeric (ou centavos), não Float
- [X] Monta a URL do banco com URL.create
- [ ] Chave do bar nunca no código do React; tablet pede a chave numa tela de login
- [X] MP Access Token só no .env do servidor (nunca no React, no Git ou em chat); gerar outro se vazar

## PIX
- [ ] Limite de requisições em /pix e /confirmar-pagamento
- [ ] Pix expirado: gerar nova cobrança com chave de idempotência nova
- [ ] E-mail do pagador em produção (a API exige um)
- [ ] Webhook do Mercado Pago com validação de assinatura (quando houver servidor público)