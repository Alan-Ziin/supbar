# SupBar — frontend

Cardápio React/Vite com a identidade visual SupBar, carrinho, pagamento pelo Mercado Pago e pedidos com QR de retirada. Usa os produtos, categorias e preços da API existente, sem modo demonstração.

## Instalação e configuração

Use uma versão de Node.js compatível com o Vite 8 (Node 22.12+ ou 20.19+).

```sh
cd frontend
npm ci
```

Copie `.env.example` para `.env.local` para configurar o ambiente. As variáveis públicas disponíveis são:

| Variável | Uso |
| --- | --- |
| `VITE_API_URL` | Origem da API. Em produção: `https://supbar.onrender.com`, sem `/api` no final. |
| `VITE_EVENT_NAME` | Nome exibido no cardápio e no QR ampliado. Padrão: `Cardápio da festa`. |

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

1. `POST /clientes` cria a identificação anônima, preservada em `localStorage.uuid_cliente`.
2. `GET /cardapio` fornece os itens disponíveis. A interface oferece busca, Bebidas/Combos e categorias adicionais retornadas pela API.
3. O carrinho persistido aceita até 20 produtos diferentes e 20 unidades por produto.
4. `POST /pedido` envia somente `uuid_client` e `itens: [{ item_id, quantidade }]`. O backend calcula o valor da compra.
5. Em **Meus pedidos**, **Pagar pedido** chama `POST /pedido/{id}/checkout` e abre o `checkout_url` fornecido pelo servidor. Pedidos antigos com `tipo_pagamento: pix` preservam o QR Pix e o código para copiar.
6. `GET /clientes/{uuid}/pedidos` atualiza a situação a cada cinco segundos. O frontend aguarda a confirmação do backend; parâmetros da URL de retorno não confirmam pagamento.
7. O QR de retirada aparece para pedido pago, com código emitido pela API e ainda não retirado. A ampliação usa fundo branco, foco acessível e tenta manter a tela acordada quando há suporte a Wake Lock. O brilho físico é ajustado pelo participante.

Falhas ao criar pedido não causam reenvio automático. A interface orienta a consultar os pedidos antes de tentar novamente.

## Organização e escopo

- `src/App.jsx` e `src/App.css`: cardápio, busca, carrinho e navegação do cliente.
- `src/MeusPedidos.jsx`: histórico, pagamento e QR de retirada.
- `src/Dialog.jsx`, `src/QrDialog.jsx`, `src/Icon.jsx`, `src/ProductArt.jsx`: componentes da interface.
- `src/cart.js` e `src/orders.js`: limites, valores, contrato do pedido e estados de retirada.
- `src/api.js` e `src/http.js`: origem configurável, requisições e identificação anônima. Cancelamento e limite de 45 segundos usam `AbortController` e temporizador, sem depender de `AbortSignal.any` ou `AbortSignal.timeout`. Timers e listeners são removidos ao terminar, inclusive em falhas.
- `assets-src/`: logo e hero originais, preservados fora da pasta publicada.
- `public/assets/`: imagens otimizadas. O navegador escolhe o tamanho pelo `srcset` e usa WebP quando disponível, com PNG/JPEG de fallback. O banner mantém prioridade de carregamento; a logo do rodapé carrega sob demanda. Produtos continuam usando ilustrações genéricas identificadas porque a API não fornece fotos.
- `tests/cart.test.mjs` e `tests/http.test.mjs`: limites, valores, payload, disponibilidade do QR e compatibilidade das requisições, incluindo cancelamento, timeout e limpeza de recursos.

### Regenerar as imagens

```sh
npm run images:optimize
```

O script usa `sharp`, uma dependência apenas de desenvolvimento, e gera as versões já incluídas em `public/assets/`: logo em 160/320/480 px, com transparência, e banner em 640/960/1672 px. As proporções e o enquadramento da interface são mantidos. O build usa os arquivos gerados e não precisa executar o otimizador.

`src/Router.jsx` mantém as entradas `/`, `/bar` e `/dono` e acrescenta as prévias descritas abaixo. A gestão de produtos existente, `src/Bar.jsx`, os estilos globais e o proxy de desenvolvimento são preservados. O backend, os modelos, o banco e a integração de pagamento do servidor permanecem no projeto original.

## Prévia de contas de bartenders

Esta etapa adiciona uma simulação identificada, mantendo o cardápio do cliente e a operação atual do bar:

- `/dono`: a autenticação por chave e a gestão de produtos continuam usando a API existente. Após entrar, a aba **Bartenders · simulação** abre a nova gestão.
- `/dono/bartenders`: prévia independente para listar, buscar, criar com nome/sobrenome, ativar/desativar e redefinir senha, sem necessidade de chave real.
- `/bartender/login`: login individual simulado por identificador único e senha. Não substitui `/bar` nem altera `sessionStorage.chave_bar`.

As contas de exemplo incluem pessoas com nomes iguais e logins diferentes. A credencial fictícia aparece somente na criação/redefinição e é descartada ao fechar o diálogo. As telas compartilham o estado em memória ao navegar pelos links da prévia; recarregar restaura os exemplos. Nenhuma senha vai para o armazenamento do navegador.

As senhas simuladas têm exatamente **8 caracteres**, com maiúscula, minúscula, número e símbolo (por exemplo, `Ex7!mP2a`). O mesmo formato é usado na criação e na redefinição simuladas. A interface usa o termo **senha** e mantém o campo de criação `senha_inicial`.

O frontend não gera senhas de produção. O adaptador simulado devolve fixtures públicas, sem chamar rotas novas. A criação simula exatamente a resposta atual do backend: dados da conta e `senha_inicial` no mesmo objeto. O campo é separado antes de guardar a conta na listagem e usado somente no diálogo com a opção de copiar. A API de listagem não fornece senha. O contrato de listagem/criação já existente e as propostas de login/desativação/redefinição estão em [docs/BARTENDERS-API.md](docs/BARTENDERS-API.md); essas últimas operações ainda não existem no backend e continuam simuladas.

### Testar as telas no navegador

```sh
npx playwright install chromium
npm run test:e2e
```

Os testes iniciam e encerram um servidor de desenvolvimento na porta 4175, usam Chromium nos tamanhos desktop/celular e verificam gestão, senha exibida uma vez, redefinição, login, acesso legado e layout. As chamadas existentes do dono são interceptadas apenas no teste; as novas telas não chamam a API. Capturas ficam em `.qa-artifacts/`, ignorada pelo Git, e rastros de falha em `test-results/`.
