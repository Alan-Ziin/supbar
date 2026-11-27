# Pix criado com resposta perdida

Testes de regressão do frontend em `e2e/checkout.spec.js`. Não alteram o código
do aplicativo, o backend ou as configurações de produção.

## Cenário

O servidor simulado recebe `POST /pedido/71/pagamento`, registra uma tentativa
pendente e seu código Pix fictício. Só depois o Playwright interrompe a resposta
com `route.abort('connectionreset')`. O navegador recebe uma falha de transporte,
não uma resposta JSON com estado incerto.

São cobertas quatro recuperações:

1. A consulta de status funciona imediatamente após a resposta perdida.
2. A consulta também fica indisponível; ao reconectar, a pessoa consulta manualmente.
3. A consulta fica indisponível; após reconectar, a pessoa recarrega a página.
4. A consulta fica indisponível; após reconectar, o polling recupera o Pix.

Nos três últimos casos, o teste aguarda pelo menos um ciclo real de consulta
durante a interrupção. Não depende de acertar o momento de desligar o Wi-Fi
nem de acelerar artificialmente o relógio do navegador.

## Critérios

- Uma única chamada ao endpoint de criação do pagamento, inclusive após recarga.
- O Pix recuperado e o identificador da tentativa são os registrados pelo servidor
  simulado antes da interrupção.
- Sem nova modalidade ou criação de Pix enquanto o resultado é incerto.
- Sem liberação de retirada enquanto o pagamento está pendente.
- Retirada disponibilizada somente depois de a API simulada informar `pago`.

## Executar

Em `frontend/`, com as dependências instaladas:

```sh
npx playwright install chromium firefox
npm run test:e2e -- e2e/checkout.spec.js
npm run test:e2e -- --config playwright.pix-recovery.config.js
```

A configuração padrão executa o checkout em Chromium desktop e celular emulado.
A configuração adicional executa os quatro novos casos no Firefox desktop e em
janela de 390 px. Essa janela não simula o hardware de um celular.

Se os navegadores estiverem no diretório local `.qa-browsers`, configure
`PLAYWRIGHT_BROWSERS_PATH` antes de instalar/executar. No PowerShell:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location).Path '.qa-browsers'
```

Todas as chamadas da API são interceptadas; a configuração e o SDK são fictícios.
Não há criação de pedido, consulta de conta ou cobrança real no Render/Mercado Pago.

## Resultado da execução

Base: `071ebc3a284d21657924252c65e693904111dc06`.

- Checkout em Chromium desktop/celular emulado: **26/26 aprovados**, incluindo
  os oito casos novos de resposta perdida.
- Resposta perdida em Firefox desktop/janela estreita: **8/8 aprovados**.
- Unitários do frontend: **69/69 aprovados**.
- Lint e build aprovados. O build mantém o aviso de chunk JavaScript acima de
  500 kB; nenhum código de produção ou dependência foi alterado nesta revisão.

## Limites

O resultado comprova a recuperação da interface diante das falhas simuladas.
Não comprova sozinho a idempotência do backend/provedor, a concorrência do estoque,
o comportamento de webhooks ou a conexão de um aparelho físico. Esses cenários
exigem suas próprias validações.
