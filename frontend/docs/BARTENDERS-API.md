# Bartenders — integração e prévias

O frontend usa as rotas existentes em `https://supbar.onrender.com`, configuráveis por `VITE_API_URL`, sem prefixo `/api` no servidor. Esta integração não altera o backend, o cardápio do cliente ou os pagamentos.

## Entradas da interface

| Entrada                   | Comportamento                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/dono`                   | Valida a chave informada pelo usuário em `/dono/verificar`. A aba **Bartenders** gerencia contas reais com a mesma chave. A gestão existente de produtos continua disponível. |
| `/bartender/login`        | Login individual real. Havendo token válido, consulta `/bartenders/me` antes de abrir a operação.                                                                             |
| `/bartender/bar`          | Scanner e confirmação de retirada com Bearer. Sem sessão validada, retorna ao login.                                                                                          |
| `/bar`                    | Acesso existente exclusivamente pela chave do bar, sem conversão automática de token.                                                                                         |
| `/dono/bartenders`        | Prévia pública exclusivamente simulada, identificada na tela.                                                                                                                 |
| `/previa/bartender/login` | Login da prévia exclusivamente simulado, identificado na tela.                                                                                                                |

As prévias usam somente `mockService.js`, mesmo que exista um token real no navegador. As contas fictícias ficam em memória; recarregar restaura os exemplos. O login da prévia não cria token nem abre a operação real.

## Dono

Todas as operações abaixo enviam `X-API-Key: chave informada pelo usuário`. A chave do dono fica somente no estado da área autenticada; não é gravada em storage nem em variável de build. Resposta `401` encerra esse acesso e volta ao formulário da chave.

| Operação         | Rota                                         | Corpo                                      | Resposta                                       |
| ---------------- | -------------------------------------------- | ------------------------------------------ | ---------------------------------------------- |
| Listar           | `GET /dono/bartenders`                       | sem corpo                                  | Lista de contas públicas                       |
| Criar            | `POST /dono/bartenders`                      | `{ "nome": "Joao", "sobrenome": "Silva" }` | `201`, conta e `senha_inicial` no mesmo objeto |
| Ativar/desativar | `POST /dono/bartenders/{id}/status`          | `{ "ativo": false }`                       | Conta pública atualizada                       |
| Redefinir senha  | `POST /dono/bartenders/{id}/redefinir-senha` | **sem corpo**                              | Conta e `senha_inicial` no mesmo objeto        |

Criação e redefinição usam exatamente o mesmo formato plano:

```json
{
  "id": 123,
  "nome": "Joao",
  "sobrenome": "Silva",
  "login": "joao.silva.123",
  "ativo": true,
  "criado_em": "2026-10-25T12:00:00Z",
  "senha_inicial": "Ex7!mP2a"
}
```

`Ex7!mP2a` é um exemplo fictício de 8 caracteres, incluindo maiúscula, minúscula, número e símbolo. A senha real é sempre gerada pelo backend. A interface envia somente os nomes na criação; não escolhe login nem senha. Nome aceita até 80 caracteres e sobrenome até 100. Pessoas com o mesmo nome são distinguidas pelo login único atribuído pelo servidor.

`contracts.js` separa `senha_inicial` e conserva somente os campos públicos na listagem. A senha aparece exclusivamente no diálogo da criação ou redefinição, com opção de copiar e seleção manual se a área de transferência falhar. Fechar o diálogo, sair da área ou mudar de seção descarta essa credencial. A senha não vai para logs, lista, storage ou URL. A cópia solicitada pelo usuário permanece na área de transferência do dispositivo.

`GET /dono/bartenders` não retorna senha. Redefinir é a única maneira de obter um novo acesso caso a senha não tenha sido guardada; não há recuperação da senha anterior. As requisições de contas e sessão usam `cache: no-store`.

## Bartender

| Operação        | Rota                                                      | Corpo                                                | Autenticação |
| --------------- | --------------------------------------------------------- | ---------------------------------------------------- | ------------ |
| Entrar          | `POST /bartenders/login`                                  | `{ "login": "joao.silva.123", "senha": "Ex7!mP2a" }` | Sem Bearer   |
| Consultar conta | `GET /bartenders/me`                                      | sem corpo                                            | Bearer       |
| Sair            | `POST /bartenders/logout`                                 | sem corpo                                            | Bearer       |
| Operar o bar    | Rotas existentes, incluindo `GET/POST /retirada/{codigo}` | conforme a rota                                      | Bearer       |

O login retorna:

```json
{
  "access_token": "token-opaco-retornado-pelo-servidor",
  "token_type": "bearer",
  "expires_in": 28800,
  "bartender": {
    "id": 123,
    "nome": "Joao",
    "sobrenome": "Silva",
    "login": "joao.silva.123",
    "ativo": true,
    "criado_em": "2026-10-25T12:00:00Z"
  }
}
```

`/bartenders/me` retorna diretamente a conta pública, sem envelope `bartender`. `/bartenders/logout` retorna `{ "ok": true }`.

`bartenderSession.js` grava **somente** `{ access_token, expires_at }` em `sessionStorage["supbar.bartender.session.v1"]`, separado de `chave_bar`. A validade local deriva de `expires_in`; a API continua sendo responsável por autenticar, expirar e revogar o token. Nunca são persistidos senha, `senha_inicial` ou a resposta completa do login. O campo de senha é esvaziado após sucesso ou erro.

Ao entrar ou restaurar a página, a operação aguarda a validação por `/me`. Chamadas autenticadas enviam exclusivamente `Authorization: Bearer TOKEN`, sem reutilizar `chave_bar`. Qualquer `401` dessas chamadas limpa a sessão e retorna ao login. Uma resposta antiga de outra sessão não apaga um token novo. Sessões locais expiradas ou corrompidas também são descartadas. Falhas de conexão em `/me` bloqueiam a operação, preservam o token e oferecem nova tentativa.

O logout envia o token ao servidor e limpa a sessão local imediatamente, inclusive em falha de conexão. Se o servidor não confirmar, a interface informa que a sessão remota pode continuar válida até expirar ou ser revogada. A chave legada não é removida pelo logout do bartender; sair do bar por chave também não apaga o token individual.

O backend existente revoga sessões ao desativar ou redefinir senha. O frontend reconhece a revogação no próximo `401`; não tenta realizar essa revogação localmente para outros dispositivos.

## Código e validação

- `ownerApi.js`: contratos do dono, chave, tratamento de `401` e respostas públicas.
- `bartenderApi.js` e `bartenderSession.js`: login, sessão, Bearer, `/me`, logout e invalidação.
- `BartenderArea.jsx`: validação e operação autenticada; reutiliza `Bar.jsx` sem substituir `/bar`.
- `StaffPreview.jsx` e `mockService.js`: prévias públicas com fixtures de 8 caracteres, sem chamadas da API.

Execute `npm test`, `npm run lint`, `npm run build` e `npm run test:e2e`. Para preparar o Chromium, execute `npx playwright install chromium`. Os testes de integração executam as telas em desktop e celular, interceptando as respostas no navegador com os contratos reais. Eles verificam headers, corpos, senha exibida uma vez, sessões, erros `401`, logout, scanner/retirada, isolamento das prévias e compatibilidade com chave. A câmera é substituída somente nos testes de retirada. Não são usadas credenciais reais nem criadas contas no Render durante os testes.

Para uso direto no Render, a origem do frontend deve estar na configuração CORS existente, permitindo `Authorization`, `X-API-Key`, `Content-Type`, `GET` e `POST`. A hospedagem do frontend deve servir `index.html` nas rotas da interface. Nenhuma alteração do backend é incluída nesta branch.
