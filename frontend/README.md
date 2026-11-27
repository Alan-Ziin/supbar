# SupBar — frontend

Cardápio React/Vite com a identidade visual SupBar, carrinho, pagamento pelo Mercado Pago e pedidos com QR de retirada. Usa os produtos, categorias e preços da API existente, sem modo demonstração.

## Instalação e configuração

Use uma versão de Node.js compatível com o Vite 8 (Node 22.12+ ou 20.19+).

```sh
cd frontend
npm ci
```

Copie `.env.example` para `.env.local` para configurar o ambiente. As variáveis públicas disponíveis são:

| Variável          | Uso                                                                             |
| ----------------- | ------------------------------------------------------------------------------- |
| `VITE_API_URL`    | Origem da API. Em produção: `https://supbar.onrender.com`, sem `/api` no final. |
| `VITE_EVENT_NAME` | Nome exibido no cardápio e no QR ampliado. Padrão: `Cardápio da festa`.         |

As variáveis `VITE_*` são aplicadas durante o build e ficam visíveis no navegador. Tokens do Mercado Pago, senhas do banco e chaves do bar/dono pertencem ao backend, nunca a essas variáveis.

### Desenvolvimento local

```sh
npm run dev
```

Sem `VITE_API_URL`, o desenvolvimento mantém o comportamento original: chamadas a `/api` passam pelo proxy do Vite para `http://localhost:8000`, removendo `/api` antes de chegar ao FastAPI. Execute também o backend local.

Para conectar diretamente ao Render, use o valor de `.env.example`. Nesse caso, a origem local exibida pelo Vite precisa estar liberada no CORS do backend.

### Verificar, compilar e publicar

```sh
npm test
npm run lint
npm run build
npm run preview
```

O build estático fica em `frontend/dist/`. Configure `VITE_API_URL=https://supbar.onrender.com` no ambiente de build da hospedagem. Sem configuração explícita, o build de produção usa essa mesma origem como padrão.

As chamadas enviadas ao Render continuam usando `/cardapio`, `/clientes`, `/pedido` e `/pedido/{id}/checkout`, sem prefixo `/api`. O backend precisa permitir a origem publicada no CORS e usar a URL do frontend em `FRONTEND_URL` para o retorno do Mercado Pago. A hospedagem deve servir `index.html` ao abrir `/bar` ou `/dono`, conforme o roteamento existente.

## Fluxo do cliente

O botão **Ver cardápio**, dentro do hero com título e subtítulo, leva diretamente aos produtos e transfere o foco ao título, respeitando a preferência por movimento reduzido. Ao lado de **FAÇA SEU PEDIDO.**, o único **Como pedir** abre uma ajuda central com três passos: escolher, criar/pagar o pedido e apresentar o QR após a confirmação do pagamento. A ajuda só aparece por ação do cliente; **Entendi**, fechar, Escape e clique no fundo encerram o diálogo e devolvem o foco ao botão. Detalhes e capturas da camada de redesign estão em [docs/REDESIGN-STREETWEAR.md](docs/REDESIGN-STREETWEAR.md).

1. `POST /clientes` cria a identificação anônima, preservada em `localStorage.uuid_cliente`.
2. `GET /cardapio` fornece os itens disponíveis. A interface oferece busca, Bebidas/Combos e categorias adicionais retornadas pela API.
3. O carrinho aceita até 10 unidades no total por pedido, somando bebidas e combos. Um combo conta como uma unidade. O limite vale no cardápio, detalhe, carrinho e API. Carrinhos antigos são ajustados ao restaurar; pedidos já criados são preservados.
4. `POST /pedido` envia somente `uuid_client` e `itens: [{ item_id, quantidade }]`. O backend calcula o valor da compra.
5. Em **Meus pedidos**, **Pagar pedido** abre `/checkout/{id}` no SUPBAR. A tela consulta o resumo/status da API e oferece Pix ou cartão pelo SDK. Pedidos legados continuam pelo pagamento anterior indicado pelo servidor.
6. `GET /clientes/{uuid}/pedidos` atualiza a situação a cada cinco segundos. O frontend aguarda a confirmação do backend; parâmetros da URL de retorno não confirmam pagamento.
7. O QR de retirada aparece para pedido pago, com código emitido pela API e ainda não retirado. A ampliação usa fundo branco, foco acessível e tenta manter a tela acordada quando há suporte a Wake Lock. O brilho físico é ajustado pelo participante.

Falhas ao criar pedido não causam reenvio automático. A interface orienta a consultar os pedidos antes de tentar novamente.

## Organização e escopo

- `src/App.jsx` e `src/App.css`: cardápio, busca, carrinho e navegação do cliente.
- `src/mira-tokens.css`: cores e fontes compartilhadas pelo cardápio, checkout, equipe e modais. Azul elétrico, branco/papel, Archivo nos títulos, Instrument Serif no apoio e Inter nos textos.
- `src/redesign.css` e `src/mira.css`: estrutura e identidade do cliente, com hero azul liso e carrinho em bottom sheet no celular.
- `src/MeusPedidos.jsx`: histórico, pagamento e QR de retirada.
- `src/Dialog.jsx`, `src/QrDialog.jsx`, `src/Icon.jsx`, `src/ProductArt.jsx`: componentes da interface.
- `src/cart.js` e `src/orders.js`: limites, valores, contrato do pedido e estados de retirada.
- `src/api.js` e `src/http.js`: origem configurável, requisições e identificação anônima. Cancelamento e limite de 45 segundos usam `AbortController` e temporizador, sem depender de `AbortSignal.any` ou `AbortSignal.timeout`. Timers e listeners são removidos ao terminar, inclusive em falhas.
- `assets-src/`: logo e hero originais, preservados fora da pasta publicada.
- `public/assets/`: imagens otimizadas. O navegador escolhe o tamanho pelo `srcset` e usa WebP quando disponível, com PNG/JPEG de fallback. O banner mantém prioridade de carregamento; a logo do rodapé carrega sob demanda. Os produtos exibem a foto de `imagem_url`, quando disponível, com ilustração de reserva. O dono gerencia as fotos pelo botão Foto; veja [configuração e testes](../docs/IMAGENS-PRODUTOS.md).
- `tests/cart.test.mjs` e `tests/http.test.mjs`: limites, valores, payload, disponibilidade do QR e compatibilidade das requisições, incluindo cancelamento, timeout e limpeza de recursos.

### Regenerar as imagens

```sh
npm run images:optimize
```

O script usa `sharp`, uma dependência apenas de desenvolvimento, e gera as versões já incluídas em `public/assets/`: logo em 160/320/480 px, com transparência, e banner em 640/960/1672 px. As proporções e o enquadramento da interface são mantidos. O build usa os arquivos gerados e não precisa executar o otimizador.

`src/Router.jsx` mantém as entradas `/`, `/bar` e `/dono` e acrescenta a operação individual descrita abaixo. A gestão de produtos existente, os estilos globais e o proxy de desenvolvimento são preservados. `src/Bar.jsx` é compartilhado entre o acesso por chave e o acesso individual; consulta e confirmação usam a origem configurada em ambos. O backend, os modelos, o banco e a integração de pagamento do servidor permanecem no projeto original.

## Contas e acesso de bartenders

A aba **Dashboard**, exclusiva do dono autenticado, acompanha vendas por festa com início imediato ou agendado, encerramento e histórico. Veja [regras, API, publicação e validação](../docs/DASHBOARD-FESTAS.md). Os valores são brutos e contabilizam pagamentos confirmados dentro do período.

As operações reais ficam nas áreas autenticadas:

- `/dono`: após validar a chave, a aba **Bartenders** lista, cria, ativa/desativa e redefine senhas com `X-API-Key`. A gestão de produtos continua disponível.
- `/bartender/login`: login individual real por identificador único e senha.
- `/bartender/bar`: valida a conta por `/bartenders/me` antes de liberar o scanner e envia Bearer nas chamadas existentes de retirada.
- `/bar`: acesso existente por chave, preservado e separado da sessão individual.

As áreas de operação compartilham o visual SUPBAR, com formulários e produtos organizados, identificação do acesso e estados de retirada destacados. Câmera bloqueada e falhas de conexão oferecem orientação e nova tentativa. Capturas de desktop/celular e detalhes do acabamento estão em [docs/ACABAMENTO-OPERACAO.md](docs/ACABAMENTO-OPERACAO.md).

Os produtos do dono também oferecem **Excluir**, com confirmação pelo nome, preservação dos pedidos antigos e conferência da lista em caso de falha. Contrato, recuperação e capturas estão em [docs/EXCLUSAO-PRODUTOS.md](docs/EXCLUSAO-PRODUTOS.md).

Criação e redefinição retornam os dados da conta e `senha_inicial` no mesmo objeto. A senha aparece somente no diálogo correspondente, com opção de copiar, e é descartada ao fechar. A listagem guarda somente os dados públicos. A geração da senha real pertence ao backend.

O token é guardado exclusivamente em `sessionStorage["supbar.bartender.session.v1"]` com sua validade, separado de `chave_bar`. A senha nunca é persistida. Logout ou `401` limpam a sessão individual e retornam ao login. Falha de conexão no logout também limpa o acesso local e informa a limitação de revogação remota.

As prévias públicas foram retiradas. Os endereços antigos redirecionam para os acessos reais, que exigem autenticação. Dados fictícios ficam somente em `tests/fixtures/`, fora do código da aplicação.

### Testar as telas no navegador

```sh
npx playwright install chromium
npm run test:e2e
```

Os testes iniciam e encerram um servidor de desenvolvimento na porta 4175, usam Chromium nos tamanhos desktop/celular e verificam gestão real, contratos de API, senha exibida uma vez, redefinição, login, Bearer, restauração, `401`, logout, retirada, acesso legado e layout. As chamadas da API são interceptadas apenas nos testes, sem criar contas ou usar credenciais reais no Render; a câmera é substituída nos testes de retirada. Capturas ficam em `.qa-artifacts/`, ignorada pelo Git, e rastros de falha em `test-results/`.

`e2e/menu-help.spec.js` também verifica a ajuda do cardápio, fechamento e foco, navegação pelo hero, busca/categorias, persistência do carrinho e uso em 320 px com movimento reduzido. As capturas para revisão desse fluxo ficam em `docs/capturas/cardapio-inicio-{desktop,mobile}.png` e `docs/capturas/cardapio-como-pedir-{desktop,mobile}.png`, com dados fictícios interceptados nos testes.

## Checkout dentro do SUPBAR

O teste de [Pix criado com resposta perdida](docs/TESTE-PIX-RESPOSTA-PERDIDA.md)
interrompe a resposta após registrar a tentativa no servidor simulado e confere
a recuperação sem novo POST de cobrança. Inclui consulta manual, recarga e
polling; há configuração adicional para Firefox desktop e janela estreita.

O botão Pagar pedido abre `/checkout/{id}` no próprio site. O backend fornece o
resumo e processa Pix/cartão pela Orders API. Apple Pay tem adaptador condicionado
à configuração e habilitação. Google Pay depende de suporte confirmado do
processador e não é oferecido nesta versão. Configuração, testes e limitações:
[Checkout Transparente](../docs/CHECKOUT-TRANSPARENTE.md).

O checkout, dono, bar e login individual usam as mesmas cores e fontes do
cardápio: azul elétrico, branco/papel, Archivo, Instrument Serif e Inter.
Formulários, equipe, estoque, retiradas, modais e estados de pagamento seguem
essa identidade. Detalhes e capturas de desktop/celular estão em
[Mira — checkout e equipe](docs/MIRA-CHECKOUT-EQUIPE.md).

O cardápio mantém o hero azul liso e as estrelas com olhos. A paleta e a
tipografia Mira agora são compartilhadas com a operação e o checkout.
Capturas, adaptações, testes
e medições com CPU/rede limitadas estão em [SupBar × Mira](docs/REDESIGN-MIRA.md).
A conferência em celular físico permanece pendente.
