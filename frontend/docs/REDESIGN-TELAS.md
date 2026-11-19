# Redesign das telas e do checkout

Registro da revisão anterior em preto/rosa. A identidade atual em azul/papel
e as capturas atualizadas estão em [Mira — checkout e equipe](MIRA-CHECKOUT-EQUIPE.md).

Aplicação de `supbar-redesign-telas.md` + patch incremental e de
`supbar-checkout-redesign.md` + patch de checkout, sobre a main `248a277`.
O patch completo das telas é uma alternativa ao incremental: não foi reaplicado,
pois o cardápio aprovado já estava na main.

## Visual

- Preto, off-white e rosa `#f9499c`, Anton nos títulos, Inter no corpo e Space
  Mono nas etiquetas. Texto preto nos botões rosas, bordas e sombras duras.
- Meus pedidos: estados de pagamento/retirada preservados, etiquetas legíveis,
  total destacado e bloco de retirada como ingresso. Só pedidos pagos e ainda
  disponíveis exibem QR. Estado vazio e botão para explorar seguem o tema.
- QR ampliado: fundo branco, código preto e branco, moldura e sombra externas.
  O conteúdo do código, sua margem de leitura e o Wake Lock não mudaram.
- Dono e bar: topo preto, faixa rosa estática, formulários, produtos, tabela da
  equipe e modais consistentes com o cardápio. Identidade da pessoa e Sair
  continuam no cabeçalho. Confirmação e erros mantêm texto e ícone além da cor.
- Checkout: cabeçalho/rodapé de ponta a ponta, título em Anton, resumo em formato
  de ticket, campos contornados, seleção Pix/cartão e cartão escuro de sucesso.
  As etapas Dados → Pagamento → Confirmação refletem o estado existente; após
  aprovação, todas ficam concluídas. Copiar Pix preserva seu feedback de texto.

## Adaptações após aplicar os patches

- Variáveis compartilhadas em `:root` para alcançar os portais; seletores de
  cliente limitados ao aplicativo e aos seus diálogos para evitar efeitos nas
  outras áreas. Ajustes responsivos anteriores do cardápio foram mantidos.
- Botões dos portais da equipe recebem o mesmo tema e estado desabilitado, com
  alvos de toque de pelo menos 48 px. O botão de ampliar QR também tem 48 px.
- Hover só com mouse; no toque, as ações primárias mantêm texto preto sobre rosa.
  Notas de pedidos/QR e etiquetas das etapas usam cinza com melhor contraste.
- Cartão de retirada concluída mantém etiquetas claras no fundo preto.
- Preferência de movimento reduzido desliga as animações e remove a linha da
  câmera. A pausa do cliente também alcança a entrada dos cartões de pedido.
- O botão primário de copiar Pix não herda o estilo dos botões secundários do
  cartão de status. O código Pix não recebe filtros, animações ou sobreposições.
- No Brick, `outlinedColor` do patch foi substituído pelas opções documentadas
  `outlinePrimaryColor` e `outlineSecondaryColor`; `buttonTextColor` explicita
  branco sobre o botão preto. Referência: [variáveis CSS do Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/additional-content/modify-css-variables?scope=prod).

## Contratos preservados

Nenhum arquivo de backend foi alterado. A origem continua configurada por
`VITE_API_URL`, com produção em `https://supbar.onrender.com`, sem prefixo `/api`.
Criação de pedido, checkout transparente e pagamento legado continuam com os
mesmos contratos, tokens do SDK, validações, tentativas e consultas de status.
O progresso visual não confirma pagamentos nem libera retirada por conta própria.

`X-API-Key` do dono/bar, Bearer do bartender, sessão em `sessionStorage`, logout,
tratamento de `401` e descarte da senha inicial ao fechar o diálogo permanecem.
As telas reais continuam autenticadas. Dados fictícios são usados só nos testes.

## Validação

Executar em `frontend/`:

```sh
npm test
npm run lint
npm run build
npm run test:e2e
```

Resultado: **54/54 testes unitários**, **106/106 testes de navegador**, lint e build aprovados.

Os testes de navegador interceptam todas as chamadas da API e substituem SDK e
câmera por implementações de teste. Não criam contas, pedidos ou cobranças reais.
Cobrem desktop e celular, 320 px, QR em paisagem, movimento reduzido, hover/toque,
modais com controles de 48 px, estados dos pedidos e etapas do checkout. Os testes
existentes continuam verificando criação, edição, pausa/exclusão, falha de conexão,
Bearer/chave, `401`, logout, retirada em duas etapas, tokens de cartão/Apple Pay,
reabertura do Pix e retomada da mesma tentativa após resultado incerto.

As capturas abaixo usam apenas dados fictícios. As animações são desativadas no
instante da captura para registrar o estado final; testes separados verificam o
comportamento de movimento reduzido e pausa.

| Tela/estado | Desktop | Celular |
| --- | --- | --- |
| Pedidos: pendente, pago e retirado | [Captura](capturas/pedidos-estados-desktop.png) | [Captura](capturas/pedidos-estados-mobile.png) |
| Pedidos: vazio | [Captura](capturas/pedidos-vazio-desktop.png) | [Captura](capturas/pedidos-vazio-mobile.png) |
| QR ampliado | [Captura](capturas/redesign-qr-desktop.png) | [Captura](capturas/redesign-qr-mobile.png) |
| Dono: produtos | [Captura](capturas/dono-desktop.png) | [Captura](capturas/dono-mobile.png) |
| Dono: equipe | [Captura](capturas/bartenders-lista-desktop.png) | [Captura](capturas/bartenders-lista-mobile.png) |
| Dono: criar conta | [Captura](capturas/bartender-criar-desktop.png) | [Captura](capturas/bartender-criar-mobile.png) |
| Dono: credenciais fictícias | [Captura](capturas/bartender-credenciais-desktop.png) | [Captura](capturas/bartender-credenciais-mobile.png) |
| Login individual | [Captura](capturas/bartender-login-desktop.png) | [Captura](capturas/bartender-login-mobile.png) |
| Bar: confirmar retirada | [Captura](capturas/bar-desktop.png) | [Captura](capturas/bar-mobile.png) |
| Bartender conectado | [Captura](capturas/bartender-bar-desktop.png) | [Captura](capturas/bartender-bar-mobile.png) |
| Retirada concluída | [Captura](capturas/retirada-sucesso-desktop.png) | [Captura](capturas/retirada-sucesso-mobile.png) |
| Checkout: dados | [Captura](capturas/checkout-dados-desktop.png) | [Captura](capturas/checkout-dados-mobile.png) |
| Checkout: pagamento | [Captura](capturas/checkout-pagamento-desktop.png) | [Captura](capturas/checkout-pagamento-mobile.png) |
| Checkout: cartão (SDK real, sem cobrança) | [Captura](capturas/checkout-cartao-real-desktop.png) | [Captura](capturas/checkout-cartao-real-mobile.png) |
| Checkout: Pix pendente | [Captura](capturas/checkout-pix-desktop.png) | [Captura](capturas/checkout-pix-mobile.png) |
| Checkout: confirmado | [Captura](capturas/checkout-confirmado-desktop.png) | [Captura](capturas/checkout-confirmado-mobile.png) |

Também há capturas atualizadas de QR inválido, pedido já retirado, câmera bloqueada,
exclusão e falha de conexão na mesma pasta.

Também foi inspecionado o **SDK real do cartão**, em desktop e celular, usando
somente a Public Key da configuração pública. O pedido e contato eram fictícios;
todas as chamadas do SupBar, incluindo cobrança, estavam interceptadas. Os 11
iframes foram carregados; nenhum dado de cartão foi preenchido e nenhum pagamento
foi enviado. Os nomes e números visíveis nos campos vazios são placeholders do SDK.

Limites: esta inspeção confirma a aparência do Brick, sem homologar transações,
Apple Pay em dispositivo compatível ou leitura de QR por câmera física. As
configurações visuais enviadas ao SDK também são verificadas nos testes automatizados.
