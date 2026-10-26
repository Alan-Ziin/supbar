# Exclusão de produtos e ajustes de conteúdo

Na área autenticada `/dono`, cada produto mantém **Editar** e **Pausar/Disponibilizar** e recebe **Excluir**. A confirmação identifica o produto pelo nome e informa que ele sairá do cardápio e que os pedidos antigos serão preservados.

## Contrato existente

```http
POST /dono/cardapio/{id}/excluir
X-API-Key: chave informada pelo dono
```

Sem corpo. Resposta: `{ "id": 123, "excluido": true }`.

O frontend usa `VITE_API_URL`, sem prefixo `/api` no Render. A implementação da exclusão lógica já pertence ao backend e não é alterada por esta branch. A conferência usa a listagem existente `GET /dono/cardapio`, que omite produtos excluídos.

## Estados da interface

| Situação                                      | Comportamento                                                                                                                                               |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confirmação                                   | Mostra o nome e o efeito da exclusão. Cancelar, fechar ou pressionar Escape não envia POST.                                                                 |
| Exclusão ou conferência em andamento          | Bloqueia ações dos produtos e o formulário. Impede confirmação duplicada e fechamento do diálogo durante a requisição.                                      |
| Exclusão confirmada pela API                  | Remove o produto da lista local, atualiza os totais e busca a lista atualizada. Limpa o formulário apenas se o produto excluído estava em edição.           |
| Falha no POST, produto ausente na conferência | Reconhece o resultado pela lista, atualiza a interface e não repete o POST.                                                                                 |
| Falha no POST, produto ainda presente         | Só oferece **Tentar excluir novamente** depois de uma consulta bem-sucedida à lista. Uma nova tentativa depende de ação explícita.                          |
| POST e conferência sem resposta               | Oferece apenas **Conferir lista**. Ao voltar aos produtos, a pendência continua identificada; reabrir o diálogo não libera outro POST antes da conferência. |
| Atualização falha após confirmação válida     | Mantém a exclusão e os totais locais; oferece recarregar a lista, sem repetir a exclusão.                                                                   |

Uma resposta incompleta de exclusão ou uma listagem inválida não é tratada como sucesso. O formulário de um produto com exclusão pendente continua bloqueado até conferir a lista, mesmo depois de fechar o diálogo. Edições de outros produtos são preservadas. As requisições mantêm a chave do dono, o timeout existente e `cache: no-store`, sem repetição automática de POST.

O estado de conferência fica em memória na área do dono. Recarregar exige entrar novamente e consultar a lista antes de habilitar as ações. Nenhuma chave ou outro segredo é adicionado ao armazenamento do navegador.

## Conteúdo

- Removido o bloco final “A festa continua. A fila, não precisa.” e os três passos repetidos do cardápio.
- O rodapé compartilhado pelo cardápio e por Meus pedidos passa a exibir **Todos os direitos reservados.** no lugar de “Feito para brindar. Do celular ao balcão.”.
- Removida a frase “Tudo por aqui, sem perder o ritmo da festa.” de Meus pedidos.
- Removidos os dois blocos de benefícios do login do bartender. O título, a descrição e o formulário passam a uma coluna centralizada, também na prévia simulada. O fluxo de login não muda.

## Validação

Execute `npm test`, `npm run test:e2e`, `npm run lint` e `npm run build`. Os testes de integração usam respostas interceptadas, sem chaves reais nem exclusões no Render. Cobrem cancelamento, produtos disponíveis e pausados, bloqueio e duplicidade, atualização de lista/totais/formulário, falhas, conferência antes de tentar novamente e reabertura de pendências. A suíte existente preserva a cobertura de produtos, autenticação, bar, carrinho e estados dos pedidos.

Capturas com dados fictícios, fora do build publicado:

| Tela                    | Desktop                                         | Celular                                        |
| ----------------------- | ----------------------------------------------- | ---------------------------------------------- |
| Confirmação de exclusão | [Desktop](capturas/excluir-produto-desktop.png) | [Celular](capturas/excluir-produto-mobile.png) |
| Produtos com Excluir    | [Desktop](capturas/dono-desktop.png)            | [Celular](capturas/dono-mobile.png)            |
| Cardápio e rodapé       | [Desktop](capturas/cardapio-desktop.png)        | [Celular](capturas/cardapio-mobile.png)        |
| Meus pedidos            | [Desktop](capturas/meus-pedidos-desktop.png)    | [Celular](capturas/meus-pedidos-mobile.png)    |
| Login centralizado      | [Desktop](capturas/bartender-login-desktop.png) | [Celular](capturas/bartender-login-mobile.png) |
