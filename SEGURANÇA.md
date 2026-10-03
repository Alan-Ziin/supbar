# Checklist de segurança (obrigatório antes de qualquer festa real)

## Rotas
- [X] Proteger rotas do bar com chave secreta (header + .env): POST /cardapio, rotas de scan, painel
- [ ] Remover/bloquear o PATCH /pedido/{id}/pago simulado; trocar por webhook que valida a assinatura do gateway
- [ ] Código de retirada: nunca em rota que lista vários clientes; uso único (409 no segundo uso)
- [ ] Impedir uso duplo do QR com trava na linha (with_for_update)

## Dados do cliente
- [ ] Servidor calcula preço e total (nunca confiar no que o celular manda)
- [ ] Limite máximo de quantidade e de itens por pedido (hoje só existe o mínimo)
- [ ] Limite de requisições (POST /clientes e POST /pedido aceitam spam)

## Configuração
- [ ] Senha forte do banco em produção
- [ ] .env fora do Git (conferir com git status antes de cada commit)
- [ ] CORS só com o domínio do app (nunca "*")
- [ ] HTTPS (a câmera do navegador também exige)
- [ ] Desligar /docs em produção
- [ ] Preço em Numeric (ou centavos), não Float