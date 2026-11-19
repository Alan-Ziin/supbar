# Mira — checkout e equipe

Redesign sobre a main `eabb4d0`, na branch `codex/mira-checkout-equipe`.
Aplica a identidade atual do cardápio a `/checkout/{id}`, `/dono`, `/bar`,
`/bartender/login` e `/bartender/bar`. Não requer mudança no backend.

## Identidade

- Azul elétrico `#1f1efe`, papel `#f7f7f5`, branco e apoio azul claro `#e8e8ff`.
  Botões e estados selecionados usam branco sobre azul; superfícies azuis
  recebem ações brancas. Bordas finas, sem sombras duras.
- Archivo com peso 850 nos títulos, Instrument Serif itálica no apoio dos
  acessos e checkout, Inter nos textos, campos e etiquetas.
- `src/mira-tokens.css`, importado pelo CSS global, compartilha a identidade
  entre cliente, checkout, operação e diálogos renderizados em portal.
  Os nomes antigos `--pink` continuam como aliases de compatibilidade do CSS.
- Header, identificação da pessoa conectada, Sair e rodapé seguem o tema.
  Dono inclui produtos, equipe, estoque, filtros e histórico de retiradas.
  As cinco etiquetas semânticas de movimentação mantêm suas cores e textos,
  preservando a distinção já aprovada entre os tipos.
- Estados de sucesso, QR inválido, retirada já registrada, carregamento,
  conexão e permissão de câmera mantêm textos e ícones próprios.

## Checkout e acessibilidade

As etapas Dados, Pagamento e Confirmação acompanham o estado do pagamento.
Em telas estreitas, número e texto de cada etapa ficam empilhados, evitando
sobreposição inclusive sem as fontes remotas. O resumo mantém valores e
quantidades visíveis; Pix e confirmação recebem o mesmo tratamento visual.

Os campos de cartão hospedados em iframes recebem a paleta pelas variáveis
visuais suportadas pelo Brick. Não mudam a criação do SDK, callbacks,
tokenização, valor calculado pelo backend nem o comportamento de Apple Pay.
O formulário real do SDK foi aberto com dados fictícios apenas para inspeção
visual: 11 iframes renderizados, nenhum pagamento enviado.

Botões e campos da operação, inclusive nos modais, têm altura mínima de 48 px.
Campos usam 16 px; foco é azul sobre papel e branco sobre superfícies azuis.
Hover só é aplicado com mouse e ponteiro preciso. Movimento reduzido continua
respeitado. A moldura do Pix não pulsa nem anima sombras; o código continua
preto sobre branco, com a margem de leitura preservada.

## Contratos preservados

A origem continua em `VITE_API_URL`, com o padrão de produção
`https://supbar.onrender.com`, sem prefixo `/api` no servidor.
Não foram alterados serviços, payloads, autenticação, armazenamento de sessão,
retomada por até oito horas, logout, `401`, chave legada do bar, estoque,
cancelamento/expiração de Pix em seis minutos ou tentativas de pagamento.
A senha inicial continua restrita ao diálogo e descartada ao fechar.

O cardápio, carrinho e QR ampliado mantêm seus fluxos. A extração dos tokens
evita duplicar a paleta entre as telas. Não há nova dependência ou imagem
de produção.

## Verificação

Em `frontend/`:

```sh
npm test
npm run lint
npm run build
npm run test:e2e
```

Resultado: **69/69 unitários**, lint e build aprovados, **182 cenários e2e
validados**. Na última execução completa, 181 passaram e um falhou ao gravar
`retirada-sucesso-desktop.png` no Windows (`UNKNOWN: unknown error, open`).
Esse cenário passou com `npm run test:e2e -- --last-failed`, sem alteração
do aplicativo. O build emite o aviso de chunk JavaScript acima de 500 kB;
esta revisão não adiciona dependências nem muda o carregamento dos módulos.

Os testes usam API, SDK e câmera interceptados, com dados fictícios. Cobrem
desktop e celular em Chromium, 320 px, fontes indisponíveis, movimento reduzido,
foco, alvos de toque, hover, CRUD de produtos/contas, retirada em duas etapas,
falhas, autenticação, sessões, filtros/contagem de estoque e pagamentos.
A inspeção adicional do SDK real consulta apenas a configuração pública;
as demais chamadas da API permanecem bloqueadas.

Celular foi emulado no navegador; não representa medição em aparelho físico.
O PR deve permanecer aberto para revisão, sem merge ou deploy na main.

## Capturas

Capturas usam exclusivamente contas, produtos, pedidos e senhas fictícios.

| Tela | Desktop | Celular |
| --- | --- | --- |
| Checkout: dados | [Imagem](capturas/checkout-dados-desktop.png) | [Imagem](capturas/checkout-dados-mobile.png) |
| Checkout: Pix | [Imagem](capturas/checkout-pix-desktop.png) | [Imagem](capturas/checkout-pix-mobile.png) |
| Checkout: cartão, SDK real | [Imagem](capturas/checkout-cartao-real-desktop.png) | [Imagem](capturas/checkout-cartao-real-mobile.png) |
| Checkout: confirmado | [Imagem](capturas/checkout-confirmado-desktop.png) | [Imagem](capturas/checkout-confirmado-mobile.png) |
| Dono: produtos | [Imagem](capturas/dono-desktop.png) | [Imagem](capturas/dono-mobile.png) |
| Dono: estoque | [Imagem](capturas/dono-estoque-desktop.png) | [Imagem](capturas/dono-estoque-mobile.png) |
| Dono: retiradas | [Imagem](capturas/dono-retiradas-desktop.png) | [Imagem](capturas/dono-retiradas-mobile.png) |
| Equipe: lista | [Imagem](capturas/bartenders-lista-desktop.png) | [Imagem](capturas/bartenders-lista-mobile.png) |
| Equipe: credencial inicial | [Imagem](capturas/bartender-credenciais-desktop.png) | [Imagem](capturas/bartender-credenciais-mobile.png) |
| Bartender: login | [Imagem](capturas/bartender-login-desktop.png) | [Imagem](capturas/bartender-login-mobile.png) |
| Bartender: bar | [Imagem](capturas/bartender-bar-desktop.png) | [Imagem](capturas/bartender-bar-mobile.png) |
| Bar: conferência | [Imagem](capturas/bar-desktop.png) | [Imagem](capturas/bar-mobile.png) |
| Bar: sucesso | [Imagem](capturas/retirada-sucesso-desktop.png) | [Imagem](capturas/retirada-sucesso-mobile.png) |
| Bar: já retirado | [Imagem](capturas/ja-retirado-desktop.png) | [Imagem](capturas/ja-retirado-mobile.png) |
| Bar: QR inválido | [Imagem](capturas/qr-invalido-desktop.png) | [Imagem](capturas/qr-invalido-mobile.png) |
| Bar: câmera bloqueada | [Imagem](capturas/camera-bloqueada-desktop.png) | [Imagem](capturas/camera-bloqueada-mobile.png) |
| Falha de conexão | [Imagem](capturas/falha-conexao-desktop.png) | [Imagem](capturas/falha-conexao-mobile.png) |
