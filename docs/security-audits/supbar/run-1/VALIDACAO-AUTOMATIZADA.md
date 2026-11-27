# Validação automatizada dos pontos informados — run-1

## Escopo e origem

Base avaliada: `c0c3bdfa271ce7bf331431ebc38c99c013875d60` (`main`).

O relatório técnico original e seus achados **não estavam disponíveis** em
`docs/security-audits/supbar/run-1/`, nos arquivos locais consultados ou na
`main` do GitHub. Este documento registra a verificação dos dois pontos
descritos pelo usuário; não substitui o relatório original. A comparação com
seu cenário, referências e recomendações exatas continua pendente.

## Resultado

| Ponto informado | Antes da correção | Depois da correção |
| --- | --- | --- |
| Confirmação legada sem exigir `accredited` | Confirmado: dois testes falharam porque a rota marcou o pedido como pago, inclusive sem `status_detail`. | Corrigido: ambos preservam o pedido aguardando pagamento, sem data de pagamento ou QR de retirada. |
| Concorrência no checkout/estoque | Não reproduzida nos quatro cenários abaixo; passaram no código original. | Os mesmos quatro cenários continuam passando. A conclusão vale para esses casos, sem encerrar o achado original indisponível. |

A alteração de produção é somente a condição
`dados.get("status_detail") == "accredited"` em
`src/routers/cliente.py::confirmar_pagamento_pix`. O total e a referência
continuam sendo conferidos e a confirmação válida continua idempotente.

Não foi alterado o controle de estoque: o código avaliado já trava o pedido
com `FOR UPDATE` e serializa as alterações de estoque com uma trava
transacional do PostgreSQL (`pg_advisory_xact_lock`).

## Cenários automatizados

Arquivo: `tests/test_auditoria_run1.py`.

1. `processed` com detalhe diferente de `accredited`: não pode marcar pago ou liberar retirada.
2. `processed` sem `status_detail`: também não pode confirmar.
3. `processed/accredited` com valor e referência corretos: confirma e preserva código/data na repetição.
4. Mesmo com `accredited`, valor incorreto, referência incorreta ou status diferente de `processed` não confirmam.
5. Três pedidos disputando a última unidade: exatamente um reserva e chama o provedor; os outros retornam 409, sem tentativa, reserva ou cobrança adicional.
6. Um combo e uma unidade avulsa disputando o estoque do mesmo componente: somente uma tentativa prossegue e os saldos permanecem consistentes.
7. Uma segunda chave chega após o commit da reserva e antes da segunda transação do primeiro checkout: retorna 409, preservando uma tentativa e uma reserva.
8. Quatro notificações de pagamento aprovado simultâneas: uma única baixa de estoque; uma nova repetição preserva o QR de retirada.

Os testes de concorrência usam transações e conexões reais de PostgreSQL,
threads e barreiras/eventos com timeout. Não usam SQLite para demonstrar
bloqueios. Os testes também verificam o banco e as movimentações, além das
respostas HTTP. Nenhuma cobrança real é executada: chamadas externas são
bloqueadas e o provedor é simulado.

## Evidência antes/depois

O commit `33d8945b2e641d100a92329074b425e2a9987b65` contém somente os novos
testes sobre a base original, antes da correção. Permite reproduzir a fase
que falha sem remover a correção manualmente.

- [Execução antes da correção](resultados-antes.txt): 8 testes, **2 falhas** na confirmação legada e 6 testes aprovados.
- [Execução depois da correção](resultados-depois.txt): **8 testes aprovados**, sem testes ignorados.
- Regressão de checkout transparente: **22 aprovados**, incluindo os casos de concorrência PostgreSQL.
- Regressão de estoque: **35 aprovados**, incluindo reservas, combos, cancelamento e expiração do Pix.
- Regressão do limite de pedidos: **7 aprovados**.

Total depois da correção: **72 testes aprovados**, executando cada arquivo
em seu próprio processo para isolar as substituições de `src.database`.

## Como reproduzir os novos testes

Com as dependências Python do projeto e `httpx` instalados, crie um banco
descartável exclusivo para estes testes. As credenciais abaixo são fictícias,
somente locais. Nunca aponte esta suíte para um banco que contenha dados úteis:
ela cria e remove as tabelas em cada teste.

```bash
docker run --rm --detach --name supbar-audit-run1-postgres \
  -e POSTGRES_PASSWORD=audit-local-only \
  -e POSTGRES_DB=supbar_audit_test \
  -p 127.0.0.1:55444:5432 postgres:17-alpine

# Aguarde o banco ficar pronto antes de executar a suíte.
docker exec supbar-audit-run1-postgres pg_isready -U postgres -d supbar_audit_test

AUDITORIA_TEST_POSTGRES=1 python -m unittest discover \
  -s tests -p test_auditoria_run1.py -v

docker stop supbar-audit-run1-postgres
```

Para reproduzir as duas falhas antes da correção, execute a mesma suíte em
um worktree separado no commit de testes indicado acima. Sem
`AUDITORIA_TEST_POSTGRES=1`, a suíte usa SQLite e **ignora** os quatro testes
de concorrência; esse modo não valida o achado de estoque.

## Limites da conclusão

Não foram usados o banco de produção, credenciais reais, cartões ou Pix reais.
Os testes não simulam todos os possíveis intercalamentos entre processos,
falhas de infraestrutura ou estados do provedor. É necessário disponibilizar
o relatório original para conferir se o cenário de concorrência apontado
pela auditoria é um dos cenários cobertos ou requer outro teste dirigido.
