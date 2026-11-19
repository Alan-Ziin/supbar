# SupBar × Mira — cardápio

Implementação de `supbar-mira-cardapio.md` e `supbar-mira-cardapio.patch`, fornecidos
pelo usuário, sobre a main `e51f238`. O patch com imagens binárias aplicou sem
conflitos. Branch original: `codex/mira-cardapio`. Ajuste posterior do hero:
`codex/hero-azul-liso`.

## Escopo

O tema azul elétrico `#1f1efe` e papel `#f7f7f5` alcança cardápio, busca, categorias,
carrinho, ajuda, Meus pedidos e QR ampliado. Archivo nos títulos, Instrument Serif
itálica no apoio e Inter nos textos. O hero usa fundo azul liso, três estrelas com olhos em SVG, entrada com mudança
de peso e CTA para o cardápio. Foto, gradiente e textura foram retirados do hero
conforme o ajuste solicitado; as seis imagens azuis sem uso foram removidas.

Na revisão original, checkout e operação mantiveram a identidade preta/rosa.
Agora também usam azul/papel; veja [Mira — checkout e equipe](MIRA-CHECKOUT-EQUIPE.md).
Autenticação, contratos da API,
pagamentos, carrinho persistido, fotos dos produtos e histórico de retiradas não
foram alterados. O QR permanece preto sobre branco para leitura.

Anton e Space Mono continuam disponíveis para a operação e checkout. Fontes e
desenhos da Mira são as aproximações fornecidas no patch; não há nova dependência
npm. A textura de papel fora do hero vem do patch; os arquivos originais do
projeto continuam preservados.

## Ajustes durante a integração

- Cores compartilhadas do aplicativo e backdrop dos portais foram isoladas para
  preservar texto preto e o tema dos modais da equipe. Os diálogos do cliente
  recebem azul, inclusive ícones e controles de quantidade.
- Hover fica restrito a mouse; toque mantém pares de cores legíveis. Botões
  desabilitados continuam distintos, com os controles confortáveis existentes.
- Pupilas seguem somente eventos de mouse e param na pausa ou com movimento
  reduzido. O frame pendente é cancelado ao desmontar a tela.
- Estrelas e olhos pausam quando saem da área visível ou quando a aba fica oculta.
  `will-change` é liberado na pausa. Não há loop JavaScript contínuo para os olhos.
- Espaço da faixa superior e largura das linhas do título foram estabilizados
  antes de carregar as fontes; tamanho do título no celular ajustado para evitar
  corte com fontes de reserva. Isso reduziu os saltos observados no carregamento.
- Testes de pedidos ainda esperavam rosa/preto e foram atualizados para azul/branco.
  A pausa agora verifica as seis animações internas, em vez do antigo selo giratório.

## Verificação

```sh
npm test
npm run lint
npm run build
npm run test:e2e
```

**Revisão original:** 58/58 unitários, 136/136 e2e, lint e build aprovados.
Nenhuma queda do Chromium na execução original (3,7 minutos).

Após o ajuste para fundo azul liso: **28/28 e2e afetados**, lint e build aprovados.
O teste confere fundo azul, ausência de foto/requisição de hero e animações.

Os testes e2e usam Chromium em desktop e celular, com API, câmera e SDK de pagamento
interceptados. Não fazem pedidos, uploads ou cobranças reais. Incluem busca, ajuda,
categorias, persistência, fotos, criação de pedido/checkout, QR, pausa, movimento
reduzido, fontes indisponíveis e larguras de 320 a 1440 px. As regressões de dono,
bar, login, pagamentos e histórico também fazem parte da suíte completa.

## Medições anteriores — laboratório, sem aparelho físico

**Histórico:** as medições abaixo são da revisão `4a88f79`, ainda com foto no
hero. Não representam uma nova medição da versão com fundo azul liso. A versão
atual não baixa imagem de hero, conforme o teste de rede em desktop/celular.

Medição do **build de produção** em Chromium 156, viewport 390×664, DPR 3, CPU
limitada em 6×, download de 1,6 Mbps e latência de 150 ms. Três contextos novos,
fontes remotas carregadas e API interceptada com dois produtos fictícios. Os
resultados não incluem o tempo da API real ou fotos de produtos no Cloudinary.

| Medida | Resultado nas três execuções |
| --- | --- |
| Primeiro conteúdo visível (FCP) | 2,28–2,40 s |
| Maior conteúdo visível (LCP) | 3,52–3,63 s |
| Deslocamento acumulado de layout | 0,035–0,039 |
| Transbordamento horizontal | Nenhum |
| Layout durante cada amostra de animação de 3 s | 0 ms |

Antes da reserva de espaço, o mesmo patch apresentou deslocamento de aproximadamente
0,26 no cenário limitado. A diferença acima é do ajuste do carregamento, não uma
comparação de pontuação entre marcas. [Dados das medições](mira-performance.json).

| Hero WebP | Anterior | Mira | Redução |
| --- | --- | --- | --- |
| 640 px | 69,3 KiB | 21,4 KiB | 69,1% |
| 960 px | 133,4 KiB | 41,5 KiB | 68,9% |
| 1672 px | 288,2 KiB | 92,9 KiB | 67,8% |

O celular emulado com DPR 3 selecionou a imagem de 1672 px; a versão menor não é
necessariamente a escolhida por todo celular. A textura de papel fora do hero adiciona 24,2 KiB e não é uma camada fixa
sobre a tela inteira. As fotos da tabela foram removidas da versão atual.

O piscar foi mantido. Em amostras de 3 s, desativá-lo reduziu um pouco o trabalho de
estilos, sem uma diferença consistente no intervalo dos frames medido. A pausa
completa praticamente eliminou as atualizações de estilos dessas animações. Isso
não comprova desempenho de GPU, consumo de bateria ou fluidez num aparelho físico.

### Conferência em celular físico ainda pendente

Não havia aparelho físico conectado. Antes do merge, conferir em Android simples e
Safari no iPhone: abrir com rede móvel, rolar até os produtos, buscar, adicionar,
abrir/fechar o carrinho e ampliar QR. Comparar animações ligadas e pausadas, incluindo
o retorno de outra aba. Se houver aquecimento ou travamento, o primeiro ajuste
visual continua sendo desligar `mira-blink` em `.mira-eye`, como orientado no MD.

## Capturas

| Tela | Desktop | Celular |
| --- | --- | --- |
| Hero | [Captura](capturas/redesign-inicio-desktop.png) | [Captura](capturas/redesign-inicio-mobile.png) |
| Cardápio | [Captura](capturas/redesign-cardapio-desktop.png) | [Captura](capturas/redesign-cardapio-mobile.png) |
| Como pedir | [Captura](capturas/cardapio-como-pedir-desktop.png) | [Captura](capturas/cardapio-como-pedir-mobile.png) |
| Carrinho | [Captura](capturas/redesign-carrinho-desktop.png) | [Captura](capturas/redesign-carrinho-mobile.png) |
| Pedidos | [Captura](capturas/pedidos-estados-desktop.png) | [Captura](capturas/pedidos-estados-mobile.png) |
| QR ampliado | [Captura](capturas/redesign-qr-desktop.png) | [Captura](capturas/redesign-qr-mobile.png) |

Capturas com dados fictícios; a captura desativa as animações para registrar o
estado final. Testes separados verificam a pausa e o movimento reduzido.
