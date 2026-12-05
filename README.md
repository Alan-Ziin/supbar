# SUPBAR

Cardápio digital com pedidos, pagamento online e retirada por QR Code.

O SUPBAR conecta o cliente, o estabelecimento e a equipe do balcão em um único fluxo: escolher os produtos, pagar pelo Mercado Pago e apresentar o QR Code para retirar o pedido.

## Funcionalidades

### Cliente

- Consulta do cardápio organizado por categorias.
- Carrinho com seleção de quantidades e cálculo do total.
- Até 10 unidades no total por pedido, somando bebidas e combos, com validação no servidor.
- Identificação automática no navegador, sem formulário de cadastro.
- Pix e cartão de crédito à vista no checkout do próprio SUPBAR, via Mercado Pago.
- Prazo de 6 minutos após gerar um Pix novo, com solicitação de cancelamento ao vencer.
- Aviso “Últimas unidades!” de 1 a 20 unidades livres; itens esgotados bloqueiam novas compras.
- Acompanhamento dos pedidos e da confirmação do pagamento.
- QR Code de retirada com opção de ampliação.
- Instruções de uso acessíveis pelo próprio cardápio.

Os meios de pagamento apresentados no checkout dependem da conta vendedora e da disponibilidade do Mercado Pago.

### Dono do estabelecimento

- Entrada por chave, com sessão de até 8 horas para retomar o acesso no navegador.
- Cadastro e edição de produtos.
- Controle de disponibilidade no cardápio.
- Contagem de estoque, composição dos combos e histórico de reservas, vendas e liberações na aba **Estoque**. [Configuração e testes](docs/ESTOQUE.md).
- Exclusão lógica de produtos, preservando os vínculos com pedidos anteriores.
- Cadastro de bartenders com login e senha inicial gerados automaticamente.
- Ativação e desativação de contas.
- Redefinição de senhas.
- Envio, substituição e remoção de fotos dos produtos pelo Cloudinary.
- Histórico de retiradas com bartender responsável, horário, itens, valor e dados
  informados pelo pagador, restrito ao dono. [Detalhes e testes](docs/HISTORICO-RETIRADAS.md).

### Bartender

- Login individual.
- Retomada da sessão de até 8 horas após recarregar ou reabrir o site.
- Consulta dos pedidos pagos.
- Leitura do QR Code pela câmera.
- Conferência dos itens antes da entrega.
- Confirmação da retirada.
- Bloqueio de uma segunda retirada do mesmo pedido.

Desativar uma conta ou redefinir sua senha encerra as sessões existentes.
O dono e os bartenders preservam o acesso em falhas temporárias de conexão.
[Funcionamento e testes das sessões](docs/SESSOES-EQUIPE.md).

## Como funciona

1. O cliente acessa o cardápio e escolhe os produtos.
2. O backend cria o pedido e calcula seu valor usando os preços do banco.
3. Ao iniciar o pagamento no checkout do SUPBAR, o backend reserva as unidades; combos reservam seus componentes.
4. O Mercado Pago envia uma notificação ao webhook do SUPBAR.
5. O backend valida a assinatura e consulta o pagamento antes de converter a reserva em venda. Recusa, cancelamento ou expiração confirmados liberam a reserva.
6. Após a confirmação, o cliente recebe o QR Code de retirada.
7. O bartender confere o pedido e registra a entrega.

Os parâmetros da URL de retorno do checkout não são usados como comprovação de pagamento.

## Tecnologias

| Camada | Tecnologias |
| --- | --- |
| Frontend | React, Vite e CSS |
| Backend | Python e FastAPI |
| Banco de dados | PostgreSQL e SQLAlchemy |
| Pagamentos | Mercado Pago — Checkout Transparente com Orders API; cobranças antigas preservadas |
| Autenticação da equipe | Sessões com token e senhas protegidas com Argon2 |
| QR Code | qrcode.react e React QR Scanner |
| Testes do frontend | Node.js e Playwright |
| Hospedagem | Render (API/PostgreSQL) e Vercel (frontend) |

## Estrutura do projeto

```text
supbar/
├── models/
│   └── models.py           # Modelos do banco e schemas
├── src/
│   ├── main.py             # Aplicação, CORS e registro dos routers
│   ├── config.py           # Variáveis de ambiente
│   ├── database.py         # Conexão e inicialização do banco
│   ├── limites.py          # Limites de requisições
│   ├── seguranca.py        # Proteção das rotas
│   ├── senhas.py           # Geração e hash de senhas
│   ├── sessoes.py          # Sessões dos bartenders
│   ├── pagamento_mp.py     # Comunicação com o Mercado Pago
│   ├── routers/
│   │   ├── cliente.py
│   │   ├── dono.py
│   │   ├── bar.py
│   │   ├── bartenders.py
│   │   └── webhook.py
│   └── services/
│       └── pagamentos.py   # Atualização dos pagamentos
├── frontend/
│   ├── src/
│   ├── tests/
│   ├── e2e/
│   └── package.json
├── requirements.txt
└── README.md
```

## Executando localmente

### Pré-requisitos

- Python compatível com as dependências de `requirements.txt`.
- Node.js compatível com o Vite 8 e npm.
- PostgreSQL em execução.
- Credenciais do Mercado Pago para os testes de pagamento.

### 1. Clonar o repositório

```bash
git clone https://github.com/Alan-Ziin/supbar.git
cd supbar
```

### 2. Preparar o backend

Crie o ambiente virtual:

```bash
python -m venv venv
```

Ative no Windows PowerShell:

```powershell
.\venv\Scripts\Activate.ps1
```

Ou no Linux/macOS:

```bash
source venv/bin/activate
```

Instale as dependências:

```bash
python -m pip install -r requirements.txt
```

### 3. Configurar as variáveis de ambiente

Crie um arquivo `.env` na raiz:

```dotenv
APP_ENV=development

DB_HOST=localhost
DB_PORT=5432
DB_NAME=supbar
DB_USER=seu_usuario
DB_PASSWORD=sua_senha

FRONTEND_URL=http://localhost:5173

BAR_API_KEY=substitua_por_uma_chave_secreta
DONO_API_KEY=substitua_por_outra_chave_secreta

MP_ACCESS_TOKEN=seu_access_token
MP_WEBHOOK_SECRET=seu_segredo_de_webhook
MP_MODO_TESTE=1
MP_EMAIL_PAGADOR=test@testuser.com
```

| Variável | Finalidade |
| --- | --- |
| `APP_ENV` | Com `production`, desativa `/docs`, `/redoc` e `/openapi.json`. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexão com o PostgreSQL. |
| `FRONTEND_URL` | Origem permitida no CORS e endereço de retorno do checkout. |
| `BAR_API_KEY` | Chave do acesso legado ao bar. |
| `DONO_API_KEY` | Chave de acesso às operações do dono. |
| `MP_ACCESS_TOKEN` | Credencial usada nas chamadas ao Mercado Pago. |
| `MP_PUBLIC_KEY` | Public Key correspondente ao Access Token, usada pelo SDK de cartão. |
| `MP_WEBHOOK_SECRET` | Segredo usado para validar as notificações recebidas. |
| `MP_MODO_TESTE` | Ativa o comportamento de teste do Pix direto quando vale `1`. |
| `MP_EMAIL_PAGADOR` | E-mail usado na criação do Pix direto. |
| `ESTOQUE_RECONCILIACAO_ATIVA` | Padrão `1`: verifica pagamentos e solicita cancelamento de Pix vencido enquanto a API está ativa. `0` desliga o processo, para testes locais. |

**`MP_MODO_TESTE=1` não transforma credenciais de produção em credenciais de teste.** O ambiente de pagamento também depende das credenciais e das contas utilizadas.

Nunca envie o `.env`, tokens ou chaves de acesso para o GitHub. Variáveis do frontend com prefixo `VITE_` são públicas e não devem conter segredos.

O banco deve existir antes da primeira execução. Na inicialização, o backend cria as tabelas ausentes e aplica os ajustes de estrutura previstos em `src/database.py`.

### 4. Iniciar a API

Execute a partir da raiz do projeto:

```bash
python -m uvicorn src.main:app --reload --host 0.0.0.0 --port 8000
```

API local:

```text
http://localhost:8000
```

Documentação em desenvolvimento:

```text
http://localhost:8000/docs
```

### 5. Preparar e iniciar o frontend

Em outro terminal:

```bash
cd frontend
npm ci
npm run dev
```

Abra o endereço informado pelo Vite, normalmente:

```text
http://localhost:5173
```

Por padrão, o frontend em desenvolvimento usa `/api`, que o proxy do Vite encaminha para `http://localhost:8000`.

Para usar outra API, crie `frontend/.env.local`:

```dotenv
VITE_API_URL=https://sua-api.example.com
```

Opcionalmente, configure o nome apresentado pela aplicação:

```dotenv
VITE_EVENT_NAME=Nome do evento
```

Reinicie o Vite após alterar essas variáveis.

## Telas principais

| Caminho no frontend | Acesso |
| --- | --- |
| `/` | Cardápio e pedidos do cliente |
| `/dono` | Gestão do estabelecimento |
| `/bartender/login` | Login individual do bartender |
| `/bartender/bar` | Operação do bartender |
| `/bar` | Acesso legado ao bar |

Esses caminhos pertencem ao frontend. A API possui suas próprias rotas.

## Rotas principais da API

### Cliente

| Método | Rota | Finalidade |
| --- | --- | --- |
| `POST` | `/clientes` | Criar identificação do cliente |
| `GET` | `/cardapio` | Consultar produtos disponíveis |
| `POST` | `/pedido` | Criar pedido |
| `GET` | `/clientes/{uuid_client}/pedidos` | Consultar pedidos do cliente |
| `POST` | `/pedido/{pedido_id}/checkout` | Abrir ou recuperar o checkout |

### Dono

As rotas abaixo exigem o cabeçalho `X-API-Key` com a chave do dono.

| Método | Rota | Finalidade |
| --- | --- | --- |
| `GET` | `/dono/verificar` | Validar acesso |
| `GET` | `/dono/cardapio` | Listar produtos |
| `POST` | `/dono/cardapio` | Criar produto |
| `POST` | `/dono/cardapio/{item_id}/editar` | Editar produto |
| `POST` | `/dono/cardapio/{item_id}/disponibilidade` | Alterar disponibilidade |
| `POST` | `/dono/cardapio/{item_id}/excluir` | Excluir produto logicamente |
| `GET` | `/dono/bartenders` | Listar bartenders |
| `POST` | `/dono/bartenders` | Criar conta |
| `POST` | `/dono/bartenders/{bartender_id}/status` | Ativar ou desativar conta |
| `POST` | `/dono/bartenders/{bartender_id}/redefinir-senha` | Gerar nova senha |

### Bartender e retirada

| Método | Rota | Finalidade |
| --- | --- | --- |
| `POST` | `/bartenders/login` | Iniciar sessão |
| `GET` | `/bartenders/me` | Consultar sessão |
| `POST` | `/bartenders/logout` | Encerrar sessão |
| `GET` | `/bar/verificar` | Validar acesso ao bar |
| `GET` | `/pedidos` | Consultar pedidos pagos |
| `GET` | `/retirada/{codigo}` | Conferir pedido |
| `POST` | `/retirada/{codigo}` | Confirmar retirada |

As chamadas autenticadas do bartender utilizam:

```http
Authorization: Bearer <access_token>
```

## Integração com o Mercado Pago

Configure a URL pública do webhook na aplicação do Mercado Pago:

```text
https://sua-api.example.com/webhooks/mercadopago
```

A integração atual recebe notificações de Orders, valida a assinatura e consulta a ordem antes de confirmar o pagamento.

Para receber notificações durante o desenvolvimento local, a API precisa estar acessível por uma URL pública HTTPS.

### Produção

- Utilize as credenciais da conta vendedora correta.
- Configure o segredo de assinatura correspondente ao webhook.
- Defina `FRONTEND_URL` com o endereço público do frontend, sem barra final.
- Defina `APP_ENV=production`.
- Desative o comportamento de teste do Pix direto com `MP_MODO_TESTE=0`.
- Para disponibilizar Pix, verifique os requisitos e a habilitação da conta vendedora no Mercado Pago.

Pagamentos com credenciais de produção podem gerar cobranças e taxas reais.

## Publicação no Render

### Backend — Web Service

Execute os comandos a partir da raiz do repositório.

**Build Command:**

```bash
pip install -r requirements.txt
```

**Start Command:**

```bash
python -m uvicorn src.main:app --host 0.0.0.0 --port $PORT
```

Cadastre as variáveis do backend no painel do Render e configure a conexão com o PostgreSQL de produção.

### Frontend — Static Site

**Root Directory:**

```text
frontend
```

**Build Command:**

```bash
npm ci && npm run build
```

**Publish Directory:**

```text
dist
```

Configure:

```dotenv
VITE_API_URL=https://sua-api.example.com
```

Para permitir acesso direto às telas internas, adicione uma regra de rewrite:

```text
Source: /*
Destination: /index.html
Action: Rewrite
```

As variáveis `VITE_` são incorporadas durante o build. Alterá-las exige uma nova publicação.

### CORS

As origens permitidas são configuradas em `src/main.py`.

Ao trocar o domínio do frontend, atualize `FRONTEND_URL` e revise a lista de origens, removendo endereços de prévia que não sejam mais necessários.

## Verificações do frontend

Dentro de `frontend/`:

```bash
npm run lint
npm test
npm run build
```

Para executar os testes de navegador:

```bash
npx playwright install chromium
npm run test:e2e
```

Os testes automatizados complementam a validação em celulares reais, principalmente para câmera, leitura de QR Code e retorno do pagamento.

## Envio ao Mercado Pago e reserva de estoque

### Dados para a avaliação de qualidade

Nas tentativas novas, o backend envia `items[].quantity` e `items[].unit_price` a partir dos itens salvos no pedido. O preço atual do cardápio não altera esse valor. Cartão e Pix novos enviam também `transactions.payments[].payment_method.statement_descriptor = "SUPBAR"`, conforme a [referência da Orders API](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/create-order/post) e o [tipo comum de meio de pagamento no SDK oficial](https://github.com/mercadopago/sdk-nodejs/blob/master/src/clients/order/create/types.ts). O reconhecimento desse campo pelo avaliador do Pix ainda precisa ser conferido em um novo pagamento de teste.

O frontend inclui diretamente em `frontend/index.html` o script oficial `https://sdk.mercadopago.com/js/v2`, conforme a [configuração oficial](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/development-environment). A tag usa `async`, para o aplicativo abrir enquanto o SDK carrega, e registra sucesso ou falha no próprio elemento, inclusive antes do React iniciar. O checkout reaproveita o SDK pronto ou aguarda a tag em andamento, sem inserir outra cópia. A inicialização com a Public Key continua no checkout e a mesma instância é reutilizada no cartão. Antes de criar um Pix novo, o envio também aguarda essa inicialização. O carregamento tem prazo de vinte segundos e ocorre em paralelo à coleta do dispositivo, sem somar os dois prazos; falha ou bloqueio do SDK mantém o Pix disponível. Sem Public Key, o Pix continua funcionando com o contrato existente.

O pacote `@mercadopago/sdk-js`, com versão fixada no lockfile, permanece como alternativa para carregar o SDK quando a tag do HTML não existe. O pacote oficial `0.0.3` mantém sua Promise mesmo depois de uma rejeição. Para preservar a recuperação do formulário de cartão, uma nova tentativa após falha carrega novamente o mesmo script oficial, sem repetir o pacote em cache. As chamadas simultâneas compartilham o carregamento, os listeners são removidos ao terminar e eventos tardios não alteram uma tentativa já encerrada.

O SDK atual mantém seu perfil de dispositivo internamente. Quando `MP_DEVICE_SESSION_ID` ainda não está disponível, o frontend carrega uma vez o coletor documentado `https://www.mercadopago.com/v2/security.js`, com `view="checkout"`. A coleta nativa do SDK continua habilitada.

O coletor começa enquanto a pessoa preenche o formulário. O envio aguarda o identificador mesmo que ele só apareça depois do `onload` do script, por até oito segundos desde o início da coleta. Cliques repetidos ficam bloqueados durante essa espera. O valor é enviado como `device_id` à API do SUPBAR, que o repassa no cabeçalho `X-meli-session-id`, seguindo as [recomendações do Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/improve-payment-approval/recommendations). Um valor já disponível é reaproveitado, sem iniciar outro coletor.

O identificador é opcional para manter compatibilidade com clientes anteriores e permitir o pagamento quando a coleta estiver bloqueada ou ultrapassar o prazo. Não é inventado, gravado no storage do navegador ou incluído na resposta pública. Uma falha remove o script e permite tentar a coleta novamente. Retomar um pagamento incerto repete o corpo anterior, sem trocar o identificador.

O frontend só acrescenta `device_id` quando `/pagamentos/config` informa `device_id_enabled: true`. Se o deploy do frontend terminar antes do backend, mantém o contrato anterior até a API atualizada estar disponível.

Os itens, o nome na fatura e o Device ID do primeiro envio são salvos em `tentativas_pagamento.dados_integracao`. Pix novos recebem também o marcador interno `descriptor_pix: true`; esse marcador não é enviado ao Mercado Pago. Pix anteriores sem o marcador continuam sem a descrição na requisição, inclusive se já possuíam o texto salvo no snapshot. Retomadas usam os mesmos metadados, mesmo após uma edição do produto ou uma mudança de sessão, e não aguardam outra inicialização do SDK. O token de cartão continua somente em memória. Não há preenchimento retroativo dos snapshots antigos, mudança no fingerprint ou troca da chave de idempotência.

Depois de publicar backend e frontend, crie **um novo Pix de teste** pelo site e avalie o novo Order ID na mesma aplicação do Mercado Pago. Confira também se a geração e a confirmação continuam funcionando. A ferramenta pede um pagamento realizado nos últimos sete dias. Os dados enviados em uma cobrança antiga não mudam com o deploy. A nova pontuação e o reconhecimento do SDK precisam dessa avaliação externa; os testes locais não garantem uma nota específica. A [documentação de migração](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/resources/migrate-payments-to-orders) descreve o critério como uso do SDK na tokenização; o Pix não gera token de cartão. Se o avaliador mantiver o alerta, encaminhe o novo Order ID e a forma de instalação ao suporte do Mercado Pago.

Cobertura local: itens e preço salvo, nome na fatura, Device ID válido/inválido/ausente, privacidade da resposta, retomada sem alterar a requisição e migração repetida. No frontend, há testes do carregador do SDK e cenários de checkout para Pix, cartão, SDK bloqueado e retomada com outro Device ID. Nenhum desses testes cobra um pagamento real.

O checkout registra no banco o início do envio, a chamada responsável e a conclusão. Esse registro é confirmado antes do POST ao Mercado Pago. A chamada externa acontece sem manter a trava do pedido ou uma transação aberta; somente a chamada responsável pode salvar seu resultado.

Uma duplicata enquanto o envio está em andamento devolve o estado atual, sem repetir o POST. Após 45 segundos sem conclusão, outra chamada pode retomar com a mesma chave de idempotência, tratando o resultado anterior como incerto. Uma recusa de validação no primeiro envio libera a reserva uma única vez; timeout ou queda de conexão preservam a reserva até confirmar o resultado. Uma confirmação recebida durante o envio não pode ser rebaixada pela resposta atrasada.

A inicialização adiciona automaticamente `envio_iniciado_em`, `envio_responsavel` e `envio_concluido_em`, sem novas variáveis de ambiente. Na primeira migração de uma tabela antiga, tentativas em `preparado` passam a `incerto`, pois a versão anterior não registrava se houve envio. A migração preserva pedidos, reservas e demais estados. Reiniciar a versão nova não altera tentativas novas ainda não enviadas. Nenhuma limpeza do banco é executada pelo código.

### Verificações

`tests/test_checkout_reserva_recusa.py` prepara o cenário exato da pendência de estoque: duas chamadas com o mesmo pedido e `tentativa_id`, com a primeira pausada depois do commit da reserva e antes da segunda transação. O provedor simulado recusa o primeiro envio com 400 ou 422, sem criar cobrança. O esperado é uma única reserva/liberação e as 10 unidades novamente disponíveis. Há controles de recusa sem duplicata, timeout seguido de 400/422 (preserva a reserva) e aprovação após timeout com notificação repetida (uma única baixa).

Esta suíte exige PostgreSQL descartável exclusivo em `127.0.0.1:55446/supbar_reserva_test`, sem substituir por SQLite. Ela cria e remove as tabelas desse banco. Em um ambiente isolado já preparado, execute em processo separado: `CHECKOUT_RESERVA_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_checkout_reserva_recusa.py -v`. Sem a flag, os 7 casos são pulados; isso não valida a pendência.

Para reproduzir a auditoria, o executor deve bloquear a rede externa, permitir somente loopback isolado para o PostgreSQL, iniciar com ambiente mínimo e dados fictícios, manter fonte e ferramentas somente leitura, restringir escrita a scratch (incluindo banco, HOME e temporários) e limitar CPU, memória, processos, arquivos, disco e tempo. Os mocks de HTTP complementam esse isolamento. Nenhuma credencial de produção é necessária.

**Resultado da execução isolada:** Ubuntu no WSL 2, Python 3.14 e PostgreSQL 18. Fonte e ferramentas montadas somente para leitura, rede restrita a um namespace com apenas loopback, UID sem privilégios, ambiente permitido explicitamente e escrita em scratch de até 256 MiB. Limites: memória de 768 MiB, 1 CPU, 96 tarefas, arquivos de até 32 MiB e 90 segundos por execução. Banco e arquivos de cada execução são descartados ao terminar.

| Cenário | Resultado dos 7 testes |
| --- | --- |
| Versão anterior à correção | 5 aprovados e 2 falhas: nas duplicatas com 400/422, a tentativa ficava `incerto`, com 2 unidades reservadas e 8 disponíveis. |
| Código integrado nesta branch | 7 aprovados: recusa libera uma vez; timeout mantém a reserva; aprovação repetida baixa uma vez. |

Também passaram 30 testes de checkout, 35 de estoque e 2 de migração, totalizando **74 aprovados nas suítes diretamente relacionadas à correção**, com os testes opcionais PostgreSQL habilitados. Isso inclui queda de conexão em socket local, concorrência real, troca do responsável pelo envio, confirmação durante timeout e inicialização repetida. A migração usa um banco descartável exclusivo em `127.0.0.1:55447/supbar_migracao_test`, com `CHECKOUT_MIGRACAO_TEST_POSTGRES=1`, em processo separado.

A regressão ampliada teve mais 88 aprovados em auditoria, retiradas, sessões da equipe, imagens, festas, inicialização e limites: **162 aprovados no total e 1 teste opcional de Wi-Fi simultâneo pulado**. O banco usa locale `C.UTF-8`, necessário para conferir a busca por acentos. Avisos de depreciação de dependências não impediram essas execuções.

**Limitação já existente:** os 11 casos de `tests/test_pix.py` não executam suas verificações porque ainda acessam `src.main.Session`; a finalização também referencia `src.main.engine`. Esses atributos não existem após a separação dos módulos. O mesmo resultado foi reproduzido na main `4351f106b50b218c3d7b4803b53fc52cb9d7ea6f`, sem esta correção. Essa suíte antiga não está incluída nos 162 aprovados e precisa ser atualizada separadamente.

A implementação parte de `envio-mercadopago.patch` (SHA-256 `205cd6b2f7df961ed38a10ccb561b8456973b298f2016dc43d9f0662d41c8760`), com a proteção adicional da primeira migração e novos testes. Os mocks não comprovam a semântica de todo erro 400/422 real do provedor. As execuções não acessam o Mercado Pago, a API publicada ou o banco hospedado.

## Cuidados de operação

- Mantenha backups do PostgreSQL e valide a restauração.
- Preserve as chaves do dono e do Mercado Pago.
- Desative as contas de funcionários que deixarem a operação.
- Utilize HTTPS para o acesso público e para a câmera.
- Acompanhe erros do backend e falhas de entrega do webhook.
- Evite usar pagamentos reais para testes rotineiros.

A identificação do cliente fica no navegador. Limpar os dados do site ou trocar de navegador pode impedir o acesso aos pedidos associados à identificação anterior.

### Limites em uma rede compartilhada

`POST /clientes` aceita até 120 identificações por minuto por IP. `POST /pedido` aceita até 120 pedidos por minuto por IP e até 20 por cliente, usando o `uuid_client` que já vem no corpo. Os contadores das duas rotas são separados. Ao atingir um limite, a resposta continua sendo `429`.

Isso permite que vários celulares no mesmo Wi-Fi façam pedidos sem dividir o antigo limite de 20. O UUID identifica o navegador; não é uma conta autenticada. O limite total por IP continua necessário, e os demais limites, incluindo login e pagamento, permanecem iguais. A mudança não altera o limite de 10 unidades por pedido.

O SlowAPI mantém os contadores na memória de cada processo; reiniciar o servidor os zera e processos diferentes não os compartilham. A identificação do IP continua sendo a já fornecida pelo servidor, sem ler manualmente cabeçalhos de proxy enviados pelo cliente. O teste de 30 clientes valida esse cenário localmente; não mede a capacidade do Render nem a velocidade do Mercado Pago.

Os testes estão em `tests/test_limites_wifi.py`, com SQLite por padrão e uma opção para 30 clientes simultâneos em PostgreSQL descartável local. Não há novas variáveis de produção, dependências ou migrações.

## Estado atual e evolução

O projeto atende atualmente a operação de um estabelecimento, com cardápio, pedidos, pagamento e retirada.

Próximas evoluções:

- Atendimento a múltiplos estabelecimentos com isolamento de dados e acessos.
- Evolução do processo de migração do banco de dados.

O gerenciamento de fotos está documentado em [Imagens dos produtos](docs/IMAGENS-PRODUTOS.md), incluindo configuração do Cloudinary, limites e testes.
