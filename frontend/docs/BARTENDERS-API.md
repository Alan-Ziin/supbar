# Bartenders — contrato proposto para alinhamento

Esta branch prepara somente o frontend. A `main` já possui o modelo `Bartender` e a listagem protegida `GET /dono/bartenders`, incorporados à base sem alterações. As demais rotas abaixo são propostas para alinhamento. **Nenhuma operação de bartenders está conectada à API nesta prévia**: todas usam um adaptador simulado identificado na interface, inclusive a listagem.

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

## Operações propostas

| Operação | Rota proposta | Corpo | Resposta de sucesso |
| --- | --- | --- | --- |
| Listar (já existe no backend; ainda simulado na tela) | `GET /dono/bartenders` | — | `200`, lista de contas públicas |
| Criar | `POST /dono/bartenders` | `{ "nome": "Ana", "sobrenome": "D’Ávila" }` | `201`, conta e credencial única |
| Alterar situação | `POST /dono/bartenders/{id}/status` | `{ "ativo": false }` | `200`, conta pública atualizada |
| Redefinir senha | `POST /dono/bartenders/{id}/redefinir-senha` | sem corpo | `200`, conta e nova credencial única |
| Login individual | `POST /bartenders/login` | `{ "login": "...", "senha": "..." }` | `200`, conta pública e sessão conforme mecanismo a alinhar |

As rotas do dono deverão exigir a autenticação/autorização do dono. O adaptador real deverá receber esse contexto; a prévia aberta não é uma tela de administração real. A origem da API continuará vindo de `VITE_API_URL`, sem prefixo `/api` no servidor.

## Criação e redefinição

```json
{
  "bartender": {
    "id": 123,
    "login": "identificador-unico-definido-pelo-backend",
    "nome": "Ana",
    "sobrenome": "D’Ávila",
    "ativo": true,
    "criado_em": "2026-10-18T12:00:00Z"
  },
  "credencial": {
    "login": "identificador-unico-definido-pelo-backend",
    "frase_senha": "frase gerada exclusivamente pelo backend"
  }
}
```

A geração de uma frase-senha fácil de memorizar pertence ao backend. O frontend apenas mostra a resposta da criação/redefinição e permite copiá-la. Não há gerador de senha de produção no navegador, campo para escolher senha na criação, recuperação de senha atual ou credencial em respostas de listagem/situação/login.

O segredo deve ser retornado somente nessa resposta, com cache desabilitado, sem registro em logs. Ao fechar o diálogo, o frontend descarta a resposta da credencial. Se os dados não foram guardados, a ação disponível é redefinir, nunca consultar a senha existente.

Redefinir invalida a senha anterior e conserva o login. Redefinir uma conta inativa não a reativa. Desativar impede novos logins. A proposta é que desativação/redefinição também revoguem sessões reais da conta; isso deverá ser acordado na implementação do backend.

## Login e sessão: decisões pendentes

Alinhar transporte, duração e revogação da sessão antes de conectar o adaptador real. A prévia retorna somente a conta pública, sem emitir tokens ou guardar credenciais de sessão. Não é feita conversão da frase-senha em uma chave do bar existente.

Proposta de erros: `401` para credencial inválida ou conta inativa com mensagem genérica; `403` para acesso sem autorização do dono; `404` para conta inexistente; `422` para campos inválidos. Respostas podem manter o padrão `{ "detail": "mensagem" }` do projeto.

## Adaptador atual

`src/staff/mockService.js` oferece `list`, `create`, `setActive`, `resetPassword` e `login`. Os componentes recebem esse serviço por propriedade, permitindo substituição por um adaptador de API depois do alinhamento.

As frases fictícias são fixtures públicas de teste. O adaptador conserva somente um digest em memória por conta para simular invalidação e login; isso não implementa autenticação ou armazenamento de senha de produção. As duas contas de exemplo com nome Lucas Almeida demonstram a distinção pelo login.

Não existe opção de ambiente que conecte automaticamente essas operações a rotas novas. A integração real e qualquer migração do acesso atual do bar ficam para uma etapa explicitamente autorizada.
