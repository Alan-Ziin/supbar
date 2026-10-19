# Bartenders — contrato proposto para alinhamento

Esta branch prepara somente o frontend. A `main` já possui o modelo `Bartender`, a listagem `GET /dono/bartenders` e a criação `POST /dono/bartenders`, incorporados à base sem alterações. Login, ativação/desativação e redefinição de senha ainda serão implementados no backend. **Nenhuma operação de bartenders está conectada à API nesta prévia**: todas usam um adaptador simulado identificado na interface, inclusive listagem e criação.

## Rotas da interface

- `/dono`: autenticação por chave e gestão de produtos existentes, com nova aba **Bartenders · simulação** após entrar.
- `/dono/bartenders`: prévia independente da gestão, sem acesso a dados reais ou necessidade de autenticar no backend.
- `/bartender/login`: prévia do futuro login individual.
- `/bar`: acesso atual por chave, preservado. O novo login nunca grava `chave_bar`, cria uma sessão real ou redireciona automaticamente para esse painel.

A navegação interna entre as duas prévias conserva os dados fictícios apenas em memória. Recarregar a página restaura as contas de exemplo. Nenhuma senha é persistida em localStorage, sessionStorage ou cookies.

## Conta pública

```json
{
  "id": 123,
  "login": "identificador-unico-definido-pelo-backend",
  "nome": "Ana",
  "sobrenome": "D’Ávila",
  "ativo": true,
  "criado_em": "2026-10-18T12:00:00Z"
}
```

O backend atribui `id` inteiro e `login`, garante a unicidade do login inclusive em criações simultâneas e permite nomes repetidos. O login permanece estável ao ativar, desativar ou redefinir senha. Nome aceita até 80 caracteres e sobrenome até 100, conforme o modelo já existente. A interface não solicita um login escolhido pelo dono nem uma senha digitada por ele.

## Operações existentes e propostas

| Operação | Rota proposta | Corpo | Resposta de sucesso |
| --- | --- | --- | --- |
| Listar (já existe no backend; ainda simulado na tela) | `GET /dono/bartenders` | — | `200`, lista de contas públicas |
| Criar (já existe no backend; ainda simulado na tela) | `POST /dono/bartenders` | `{ "nome": "Joao", "sobrenome": "Silva" }` | `201`, dados da conta e `senha_inicial` no mesmo objeto |
| Alterar situação | `POST /dono/bartenders/{id}/status` | `{ "ativo": false }` | `200`, conta pública atualizada |
| Redefinir senha | `POST /dono/bartenders/{id}/redefinir-senha` | sem corpo | `200`, conta e nova credencial única |
| Login individual | `POST /bartenders/login` | `{ "login": "joao.silva.123", "senha": "Ex7!mP2a" }` | `200`, conta pública e sessão conforme mecanismo a alinhar |

As rotas existentes de listagem/criação exigem o header `X-API-Key: chave do dono`. A criação envia somente `nome` e `sobrenome` com `Content-Type: application/json`. O adaptador real deverá receber a chave no contexto autenticado do dono; a prévia aberta não é uma tela de administração real. A origem da API continuará vindo de `VITE_API_URL`, sem prefixo `/api` no servidor. As futuras rotas do dono também deverão exigir sua autenticação/autorização.

## Resposta de criação já implementada

```json
{
  "id": 123,
  "nome": "Joao",
  "sobrenome": "Silva",
  "login": "joao.silva.123",
  "ativo": true,
  "criado_em": "2026-10-18T12:00:00Z",
  "senha_inicial": "Ex7!mP2a"
}
```

A geração da senha pertence ao backend. O formato atual contém exatamente **8 caracteres**, incluindo maiúscula, minúscula, número e símbolo. `Ex7!mP2a` é um exemplo fictício, usado apenas na simulação e na documentação.

`senha_inicial` aparece somente na resposta da criação, nunca na listagem. `src/staff/contracts.js` separa esse campo antes de guardar os dados públicos da conta e o entrega somente ao diálogo de criação, com opção de copiar. Não há gerador de senha de produção no navegador, campo para escolher senha na criação ou recuperação de senha atual.

O backend já retorna a criação com `Cache-Control: no-store`. Ao fechar o diálogo, o frontend descarta a credencial; ela não entra na listagem, em logs ou no armazenamento do navegador. Se os dados não foram guardados, a interface oferece a redefinição simulada; a redefinição real depende da futura rota do backend, nunca de consultar a senha existente.

## Redefinição: proposta ainda simulada

O formato de resposta da futura redefinição ainda precisa ser alinhado. A prévia devolve internamente conta e nova credencial de uso único, sem reutilizar o campo de API `senha_inicial` para uma rota inexistente.

Redefinir invalida a senha anterior e conserva o login. Redefinir uma conta inativa não a reativa. Desativar impede novos logins. A proposta é que desativação/redefinição também revoguem sessões reais da conta; isso deverá ser acordado na implementação do backend.

## Login e sessão: decisões pendentes

Alinhar transporte, duração e revogação da sessão antes de conectar o adaptador real. A prévia retorna somente a conta pública, sem emitir tokens ou guardar credenciais de sessão. Não é feita conversão da senha em uma chave do bar existente.

Proposta de erros: `401` para credencial inválida ou conta inativa com mensagem genérica; `403` para acesso sem autorização do dono; `404` para conta inexistente; `422` para campos inválidos. Respostas podem manter o padrão `{ "detail": "mensagem" }` do projeto.

## Adaptador atual

`src/staff/mockService.js` oferece `list`, `create`, `setActive`, `resetPassword` e `login`. Os componentes recebem esse serviço por propriedade, permitindo substituição por um adaptador de API depois do alinhamento.

As senhas fictícias são fixtures públicas de teste, com o mesmo formato de 8 caracteres usado pelo backend. O adaptador conserva somente um digest em memória por conta para simular invalidação e login; isso não implementa autenticação ou armazenamento de senha de produção. As duas contas de exemplo com nome Lucas Almeida demonstram a distinção pelo login.

Não existe opção de ambiente que conecte automaticamente essas operações a rotas novas. A integração real e qualquer migração do acesso atual do bar ficam para uma etapa explicitamente autorizada.
