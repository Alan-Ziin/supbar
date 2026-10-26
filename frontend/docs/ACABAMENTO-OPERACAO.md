# Acabamento da operação SUPBAR

As telas `/dono`, `/bar`, `/bartender/login` e `/bartender/bar` compartilham o cabeçalho, o rodapé e a linguagem visual do SUPBAR: preto, branco, cinzas neutros, títulos marcantes e detalhes editoriais. Os estilos ficam limitados à classe `ops-app`; o cardápio e as prévias públicas conservam sua apresentação.

## Uso

- **Dono:** formulário de cadastro/edição e produtos em áreas distintas. Cada produto mostra nome, categoria, preço, disponibilidade e ações. No celular, as áreas aparecem em sequência. Ao editar, o foco volta ao nome do produto. Mantidos os limites, categorias e corpos das requisições existentes.
- **Retirada:** quantidades e itens em destaque, confirmação em duas etapas e retorno à leitura do próximo QR. Sucesso, pedido já retirado e QR inválido têm título, ícone e orientação próprios; sua identificação não depende de cor.
- **Carregamento e rede:** operações pendentes são identificadas e os botões correspondentes ficam bloqueados. O dono pode recarregar a lista após uma falha. Se houver falha ao confirmar a retirada, a recuperação consulta o pedido por GET antes de permitir outra confirmação; nenhum POST é repetido automaticamente.
- **Câmera:** permissão negada orienta abrir as permissões do site. Câmera ausente, ocupada, navegador sem suporte e outras falhas recebem instruções específicas, com nova tentativa explícita.
- **Acesso:** nome e login reais do bartender aparecem no cabeçalho com o botão **Sair**. Acessos por chave são identificados como **Dono** ou **Equipe do bar**; não se inventa um nome pessoal ausente na API. Permanecem a separação de `chave_bar` e token, o logout e o tratamento de `401`.
- **Celular e teclado:** botões de pelo menos 48 px, inclusive nos modais de bartenders renderizados por portal; o botão de fechar desses modais tem pelo menos 48 × 48 px. Campos com fonte de 16 px, textos com quebra em nomes longos, foco no resultado e na confirmação, anúncios de estados e respeito à preferência por movimento reduzido. A caixa de seleção usa o rótulo inteiro como área de toque. Os efeitos de hover dos botões da operação, da equipe e do fechar são limitados a dispositivos com hover e ponteiro preciso.

Não há novas rotas, dependências ou campos de API, alterações no backend, nos pagamentos ou na identificação anônima do cliente. Dono e bar por chave usam o mesmo helper HTTP já existente, incluindo cancelamento e limite de 45 segundos para evitar carregamentos indefinidos. As chaves e o token continuam sendo enviados somente pelos mecanismos existentes.

## Capturas para revisão

**As capturas usam somente dados fictícios fornecidos pelos testes.** Não exibem chaves, tokens, senhas nem dados reais do evento. As operações em produção continuam conectadas à API real. A câmera é substituída nos testes de retirada; a captura de permissão negada mostra a interface real de orientação.

| Tela               | Desktop                                                                    | Celular                                                                   |
| ------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `/dono`            | [Cadastro e produtos](capturas/dono-desktop.png)                           | [Cadastro e produtos](capturas/dono-mobile.png)                           |
| `/bar`             | [Conferência e confirmação](capturas/bar-desktop.png)                      | [Conferência e confirmação](capturas/bar-mobile.png)                      |
| `/bartender/login` | [Login individual](capturas/bartender-login-desktop.png)                   | [Login individual](capturas/bartender-login-mobile.png)                   |
| `/bartender/bar`   | [Pessoa conectada e pedido](capturas/bartender-bar-desktop.png)            | [Pessoa conectada e pedido](capturas/bartender-bar-mobile.png)            |
| Sucesso            | [Retirada confirmada](capturas/retirada-sucesso-desktop.png)               | [Retirada confirmada](capturas/retirada-sucesso-mobile.png)               |
| Pedido já retirado | [Estado e nova leitura](capturas/ja-retirado-desktop.png)                  | [Estado e nova leitura](capturas/ja-retirado-mobile.png)                  |
| QR inválido        | [Estado e orientação](capturas/qr-invalido-desktop.png)                    | [Estado e orientação](capturas/qr-invalido-mobile.png)                    |
| Câmera bloqueada   | [Permissão e nova tentativa](capturas/camera-bloqueada-desktop.png)        | [Permissão e nova tentativa](capturas/camera-bloqueada-mobile.png)        |
| Falha de conexão   | [Orientação antes de salvar novamente](capturas/falha-conexao-desktop.png) | [Orientação antes de salvar novamente](capturas/falha-conexao-mobile.png) |

## Verificação e reprodução

```sh
npm test
npm run lint
npm run build
npm run test:e2e
```

Os testes de navegador iniciam o Vite na porta 4175 e interceptam a API, sem usar credenciais reais ou escrever no Render. `e2e/operations.spec.js` verifica os contratos de criação, edição e disponibilidade dos produtos; carregamento, falha e lista vazia; leitura, cancelamento, confirmação e falha de retirada; permissão da câmera; identificação da pessoa conectada; controles de toque e ausência de rolagem horizontal, incluindo larguras de 320 px para os acessos. A suíte existente continua verificando autenticação, Bearer, `401`, logout e isolamento das prévias.

As capturas são regeneradas em `docs/capturas/` pelos testes desktop e celular. Elas são documentação de revisão e não entram no build publicado. Rastros de falha e outras capturas temporárias continuam ignorados pelo Git.
