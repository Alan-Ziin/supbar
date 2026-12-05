import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  sdkLocal: [async ({ context }, use) => {
    // O HTML agora pede o SDK em todas as páginas. Os testes não dependem
    // da rede do Mercado Pago; o checkout define seu próprio SDK simulado.
    await context.route('https://sdk.mercadopago.com/js/v2', (route) => route.fulfill({
      contentType: 'application/javascript',
      body: 'window.MercadoPago = class {}',
    }))
    await use()
  }, { auto: true }],
})

export { expect }
