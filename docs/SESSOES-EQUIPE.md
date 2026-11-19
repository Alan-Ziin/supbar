# Retomada do acesso do dono e dos bartenders

O dono antes mantinha a chave apenas no estado da página. Recarregar ou abrir
o cardápio na mesma aba perdia esse estado. O bartender já tinha sessão de
8 horas, mas o token ficava limitado à aba; uma falha ao conferir o acesso
também podia exibir o formulário de login mesmo com sessão válida guardada.

## Comportamento

- Dono e bartender usam sessões de **até 8 horas**, contadas a partir do login.
- Recarregar, visitar o cardápio ou reabrir o site no mesmo navegador retoma o
  token e confirma sua validade no backend, sem repetir chave/senha.
- Recarga e uso do site não renovam o prazo. O servidor aplica a expiração,
  independentemente de alterações no relógio ou armazenamento do navegador.
- Falhas de rede, timeout e respostas 5xx mantêm o token e oferecem recuperação.
  Uma resposta 401 do acesso atual encerra a sessão local e pede nova entrada.
- “Sair” limpa o acesso imediatamente e solicita revogação no servidor.
  Outras abas do mesmo navegador acompanham a saída daquele papel.
- Dono, bartender, chave legada do bar, identidade do cliente e carrinho têm
  armazenamentos independentes. Pedidos e reservas não encerram esses acessos.
- Desativar um bartender ou redefinir sua senha continua revogando as sessões.
  Tokens do dono não dão acesso ao bar, nem tokens do bartender à gestão.

Use **Sair** ao terminar em um aparelho compartilhado. Se o servidor estiver
indisponível durante a saída, a remoção local é imediata; a interface informa
que a sessão remota pode continuar válida até expirar ou ser revogada.

## Armazenamento

O navegador guarda somente `access_token` e `expires_at`, em chaves separadas:

| Papel | Chave do navegador |
| --- | --- |
| Dono | `supbar.owner.session.v1` |
| Bartender | `supbar.bartender.session.v1` |

O armazenamento preferencial é `localStorage`, para permitir retomada em
novas abas ou após reabrir o navegador dentro do prazo. Senha, senha inicial e
`DONO_API_KEY` não são persistidas. A sessão antiga do bartender em
`sessionStorage` migra com a validade original, sem ganhar mais 8 horas.

Se o navegador bloquear armazenamento persistente, usa o armazenamento da aba;
se ambos estiverem indisponíveis, o acesso funciona em memória durante aquela
visita. Nesses casos não é possível garantir retomada após fechar/recarregar.
Limpar os dados do navegador também exige nova entrada.

## Backend do dono

Novos endpoints:

| Requisição | Autenticação | Resultado |
| --- | --- | --- |
| `POST /dono/sessoes` | `X-API-Key` com a chave do dono | Token Bearer e validade de 28.800 segundos. |
| `GET /dono/verificar` | Bearer da sessão ou chave legada | Confirmação do acesso, sem cache. |
| `POST /dono/sessoes/sair` | Bearer da sessão | Revoga esse token. |

Todas as áreas do dono aceitam a sessão Bearer. A chave direta continua
disponível para integrações existentes. Uma sessão Bearer não cria outra sessão
sem a chave inicial. A entrada tem limite de 10 tentativas por minuto por IP,
incluindo tentativas inválidas.

A tabela nova `sessoes_dono` guarda apenas o hash do token, uma impressão da
chave configurada e a expiração. Tokens são aleatórios e não são recuperáveis
pelo hash. Uma sessão só é aceita enquanto vinculada à chave atualmente
configurada em `DONO_API_KEY`.

O backend continua validando sessões de bartender no banco e não modifica seu
prazo original de oito horas. O frontend descarta respostas 401 antigas que
pertenciam a outro token, para não apagar uma sessão nova criada em paralelo.

## Deploy e conferência

Não há novas variáveis ou dependências. A inicialização cria a tabela ausente,
preservando produtos, estoque, pedidos e contas. Publique backend e frontend;
aguarde os dois deploys terminarem antes de testar a entrada do dono.

1. Entre em `/dono` com sua chave uma vez. Atualize a página, abra o cardápio
   e volte à gestão: não deve pedir a chave novamente.
2. Abra `/dono` em outra aba do mesmo navegador: deve conferir e retomar o acesso.
3. Entre em `/bartender/login`. Atualize, visite o cardápio e reabra o acesso
   em outra aba: deve retomar a conta, sem repetir a senha.
4. Faça pedidos/reservas do cliente em outra aba. Atualize dono e bartender;
   os acessos devem continuar ativos dentro do prazo.
5. Em **Sair**, as outras abas do mesmo papel também devem pedir entrada.
   Sair do dono não encerra o bartender e vice-versa.
6. Em teste, bloqueie a rede e recarregue: deve oferecer recuperar o acesso,
   preservando o token. Reconecte e use o botão de recuperação.
7. Confira que desativar ou redefinir senha do bartender ainda bloqueia o token
   antigo. O fim das oito horas também exige nova entrada.

No primeiro acesso do dono após esta atualização, informe a chave para gerar
a sessão. Uma aba antiga que só tinha a chave em memória não pode recuperar
esse estado depois de ser recarregada; as entradas seguintes usam o token.

## Testes isolados

```bash
python -m unittest discover -s tests -p test_sessoes_equipe.py -v
cd frontend
npm run lint
npm test
npm run build
npm run test:e2e
```

`SESSOES_TEST_POSTGRES=1` usa exclusivamente PostgreSQL descartável em
`127.0.0.1:55443/supbar_auth_test`, com senha local de teste
`sessoes-local-only`; recria as tabelas. Nunca use banco de produção nesses
testes. Serviços externos e API nos testes de navegador são simulados.
