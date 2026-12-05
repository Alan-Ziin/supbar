import { test, expect } from './fixtures'

const API = 'https://supbar.onrender.com'
const uuid = '22222222-2222-4222-8222-222222222222'
const initial = {
  pedido_id: 71,
  total: '12.50',
  status: 'novo',
  tentativa_id: null,
  itens: [{ nome: 'Água mineral', quantidade: 2, preco_unitario: '6.25' }],
}
const configuration = {
  public_key: 'TEST-public-only',
  device_id_enabled: true,
  apple_pay: { enabled: false },
  google_pay: { enabled: false },
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (value) => localStorage.setItem('uuid_cliente', value),
    uuid
  )
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({ json: configuration })
  )
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({ json: initial })
  )
  await page.route('https://sdk.mercadopago.com/js/v2', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    window.MercadoPago = class {
      constructor(key) {
        window.testPublicKey = key;
        window.testSdkInstances = (window.testSdkInstances || 0) + 1;
      }
      bricks() { return { create: async (type, id, settings) => {
        window.testCardSettings = settings;
        const target = document.getElementById(id);
        const input = document.createElement('input'); input.setAttribute('aria-label', 'Nome no cartão'); target.append(input);
        const button = document.createElement('button'); button.textContent = 'Pagar com cartão'; button.type = 'button'; target.append(button);
        button.onclick = () => settings.callbacks.onSubmit({ token: 'unit-card-token', payment_method_id: 'visa', transaction_amount: 0.01 }, { paymentTypeId: 'credit_card' });
        settings.callbacks.onReady();
        return { unmount: () => { button.remove(); input.remove() } };
      } } }
      quickCheckout() { return { create: async (id, settings) => {
        const button = document.createElement('button'); button.textContent = 'Pagar com Apple Pay';
        document.getElementById(id).append(button);
        button.onclick = () => settings.applePay.callbacks.onTokenGenerated('unit-apple-token', '123456', 'visa');
        return { unmount: () => button.remove() };
      } } }
    }
  `,
    })
  )
  await page.route('https://www.mercadopago.com/v2/security.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.MP_DEVICE_SESSION_ID = 'device-collector-unit'`,
    })
  )
})

async function capture(page, name, testInfo) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: `docs/capturas/checkout-${name}-${testInfo.project.name}.png`,
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
  })
}
async function currentStep(page, label) {
  await expect(
    page.locator('.checkout-steps [aria-current="step"]')
  ).toHaveText(label)
}
async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  const overlappingSteps = await page
    .locator('.checkout-steps li')
    .evaluateAll((steps) =>
      steps.some((step, index) => {
        const next = steps[index + 1]
        const range = document.createRange()
        range.selectNodeContents(step)
        return (
          next &&
          range.getBoundingClientRect().right >
            next.getBoundingClientRect().left
        )
      })
    )
  expect(overlappingSteps).toBe(false)
}

async function dados(page) {
  await page.getByLabel('E-mail', { exact: true }).fill('buyer@example.test')
  await page.getByLabel('CPF', { exact: true }).fill('12345678909')
  await page.getByRole('button', { name: 'Continuar para pagamento' }).click()
}

test('checkout mantém resumo, fica no site e não oferece boleto ou frete', async ({
  page,
}, testInfo) => {
  await page.goto('/checkout/71')
  await expect(
    page.getByRole('heading', { name: '1. Seus dados' })
  ).toBeVisible()
  await expect(page.getByLabel('Resumo do pedido')).toContainText(
    'Água mineral'
  )
  await expect(page.getByLabel('Resumo do pedido')).toContainText('12,50')
  await expect(page.getByLabel('CEP', { exact: true })).toHaveCount(0)
  await currentStep(page, '1Dados')
  await expect(page.locator('.checkout-page')).toHaveCSS('margin', '0px')
  await expect(page.locator('.checkout-header')).toHaveCSS(
    'background-color',
    'rgb(31, 30, 254)'
  )
  await expect(page.locator('.checkout-summary')).toHaveCSS(
    'box-shadow',
    'none'
  )
  await capture(page, 'dados', testInfo)
  await dados(page)
  await currentStep(page, '2Pagamento')
  await expect(page.getByRole('button', { name: /^Pix/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Cartão/ })).toBeVisible()
  await expect(
    page.getByRole('button', { name: /boleto|Google Pay|Apple Pay/i })
  ).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await capture(page, 'pagamento', testInfo)
  const selectedMethod = page.getByRole('button', { name: /^Pix/ })
  await expect(selectedMethod).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(selectedMethod.locator('svg')).toHaveCSS(
    'color',
    'rgb(255, 255, 255)'
  )
  await page.setViewportSize({ width: 320, height: 760 })
  await noOverflow(page)
})

test('checkout cabe em 320 px sem fontes remotas e com movimento reduzido', async ({
  page,
}) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.setViewportSize({ width: 320, height: 760 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/checkout/71')
  await expect(page.getByLabel('E-mail', { exact: true })).toBeVisible()
  await noOverflow(page)
  const continueButton = page.getByRole('button', {
    name: 'Continuar para pagamento',
  })
  await expect(continueButton).toHaveCSS('background-color', 'rgb(31, 30, 254)')
  await continueButton.click()
  await expect(page.getByLabel('E-mail', { exact: true })).toBeFocused()
  await currentStep(page, '1Dados')
  await expect(page.locator('.checkout-line-mask > span').first()).toHaveCSS(
    'animation-name',
    'none'
  )
  await dados(page)
  await noOverflow(page)
  await expect(page.getByRole('button', { name: /^Gerar Pix/ })).toHaveCSS(
    'background-color',
    'rgb(31, 30, 254)'
  )
})

test('Pix usa tentativa única, restaura após reload e só libera retirada após confirmação', async ({
  page,
}, testInfo) => {
  const writes = []
  let state = initial
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({ json: state })
  )
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    const body = route.request().postDataJSON()
    writes.push(body)
    await new Promise((resolve) => setTimeout(resolve, 150))
    state = {
      ...initial,
      status: 'pendente',
      metodo: 'pix',
      tentativa_id: body.tentativa_id,
      qr_code: 'PIX-UNIT-ONLY',
    }
    await route.fulfill({ json: state })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  await currentStep(page, '3Confirmação')
  await expect(
    page.getByRole('button', { name: 'Copiar código Pix', exact: true })
  ).toHaveCSS('background-color', 'rgb(31, 30, 254)')
  await capture(page, 'pix', testInfo)
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    uuid_client: uuid,
    metodo: 'pix',
    payer: { email: 'buyer@example.test' },
  })
  expect(writes[0]).not.toHaveProperty('total')
  await page.reload()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(writes).toHaveLength(1)
  await expect(
    page.getByRole('link', { name: /Ver QR de retirada/ })
  ).toHaveCount(0)
  state = { ...state, status: 'pago' }
  await page
    .getByRole('button', { name: 'Consultar pagamento', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Pagamento confirmado.' })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Ver QR de retirada/ })
  ).toBeVisible()
  await expect(page.locator('.checkout-steps .is-done')).toHaveCount(3)
  await expect(page.locator('.checkout-steps [aria-current]')).toHaveCount(0)
  await capture(page, 'confirmado', testInfo)
  await page.setViewportSize({ width: 320, height: 760 })
  await noOverflow(page)
})

// Persiste a cobrança no servidor simulado ANTES de interromper a resposta.
// Diferente de devolver status "incerto", isto causa uma falha real no fetch.
async function pixComRespostaPerdida(page, connection) {
  const server = { payment: initial, writes: [], failedReads: 0, reads: [] }
  await page.route(`${API}/pedido/71/pagamento/status`, async (route) => {
    if (connection.offline) {
      server.failedReads++
      return route.abort('internetdisconnected')
    }
    server.reads.push(structuredClone(server.payment))
    await route.fulfill({ json: server.payment })
  })
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    const body = route.request().postDataJSON()
    server.writes.push(body)
    // Se a interface tentar criar outra cobrança, falha mesmo se o estado
    // final e o QR exibido parecerem corretos.
    expect(server.writes).toHaveLength(1)
    server.payment = {
      ...initial,
      status: 'pendente',
      metodo: 'pix',
      tentativa_id: body.tentativa_id,
      qr_code: 'PIX-FICTICIO-RESPOSTA-PERDIDA',
    }
    connection.offline = connection.stayOffline
    await route.abort('connectionreset')
  })
  return server
}

async function conferirPixRecuperado(page, server) {
  await expect(
    page.getByRole('heading', { name: 'Seu Pix está pronto.' })
  ).toBeVisible({ timeout: 12000 })
  await page.getByText('Ver código Pix', { exact: true }).click()
  await expect(page.getByLabel('Código Pix', { exact: true })).toHaveValue(
    server.payment.qr_code
  )
  expect(server.writes).toHaveLength(1)
  expect(server.payment.tentativa_id).toBe(server.writes[0].tentativa_id)
  expect(
    server.reads.some(
      (state) => state.tentativa_id === server.writes[0].tentativa_id
    )
  ).toBe(true)
  await expect(
    page.getByRole('button', {
      name: /Gerar Pix de|^Cartão|Retomar a mesma tentativa/,
    })
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /Ver QR de retirada/ })
  ).toHaveCount(0)
}

test('Pix criado com resposta perdida é recuperado pela consulta sem repetir cobrança', async ({
  page,
}) => {
  const server = await pixComRespostaPerdida(page, {
    offline: false,
    stayOffline: false,
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await conferirPixRecuperado(page, server)
  expect(server.failedReads).toBe(0)
  await page.reload()
  await conferirPixRecuperado(page, server)
})

for (const recovery of ['consulta manual', 'recarga', 'consulta periódica']) {
  test(`Pix criado durante queda permanece protegido e recupera por ${recovery}`, async ({
    page,
  }) => {
    const connection = { offline: false, stayOffline: true }
    const server = await pixComRespostaPerdida(page, connection)
    await page.goto('/checkout/71')
    await dados(page)
    await page.getByRole('button', { name: /Gerar Pix de/ }).click()
    await expect(
      page.getByRole('heading', { name: 'Aguardando confirmação.' })
    ).toBeVisible()
    await expect(page.getByRole('alert')).toContainText(
      'A conexão foi interrompida'
    )
    await expect(
      page.getByRole('button', { name: /Gerar Pix de|^Cartão/ })
    ).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: /Ver QR de retirada/ })
    ).toHaveCount(0)
    // Aguarda um ciclo real de consulta sem rede, sem repetir o POST.
    await expect
      .poll(() => server.failedReads, { timeout: 12000 })
      .toBeGreaterThanOrEqual(2)
    expect(server.writes).toHaveLength(1)
    connection.offline = false
    if (recovery === 'consulta manual') {
      await page
        .getByRole('button', { name: 'Consultar pagamento', exact: true })
        .click()
    } else if (recovery === 'recarga') {
      await page.reload()
    }
    await conferirPixRecuperado(page, server)
    server.payment = { ...server.payment, status: 'pago' }
    await page
      .getByRole('button', { name: 'Consultar pagamento', exact: true })
      .click()
    await expect(
      page.getByRole('heading', { name: 'Pagamento confirmado.' })
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: /Ver QR de retirada/ })
    ).toBeVisible()
    expect(server.writes).toHaveLength(1)
  })
}

test('cartão usa token do SDK e não armazena dados sensíveis', async ({
  page,
}) => {
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({ json: { ...initial, status: 'pago' } })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /^Cartão/ }).click()
  await expect(page.getByLabel('Nome no cartão')).toBeVisible()
  const variables = await page.evaluate(
    () => window.testCardSettings.customization.visual.style.customVariables
  )
  expect(variables).toMatchObject({
    baseColor: '#1f1efe',
    buttonTextColor: '#ffffff',
    outlinePrimaryColor: '#1f1efe',
    outlineSecondaryColor: '#5555cf',
  })
  expect(variables).not.toHaveProperty('outlinedColor')
  await page
    .getByRole('button', { name: 'Pagar com cartão', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Pagamento confirmado.' })
  ).toBeVisible()
  expect(body).toMatchObject({
    metodo: 'cartao',
    device_id: 'device-collector-unit',
    token: 'unit-card-token',
    payment_method_id: 'visa',
    installments: 1,
  })
  expect(body).not.toHaveProperty('transaction_amount')
  const stored = await page.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage })
  )
  expect(stored).not.toMatch(
    /unit-card-token|12345678909|buyer@example|device-collector-unit/
  )
  expect(
    await page.evaluate(() => window.testCardSettings.initialization.amount)
  ).toBe(12.5)
})

test('timeout bloqueia outra modalidade e retoma exatamente a mesma tentativa', async ({
  page,
}) => {
  const bodies = []
  let state = initial
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({ json: state })
  )
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    const body = route.request().postDataJSON()
    bodies.push(body)
    state = {
      ...initial,
      status: bodies.length === 1 ? 'incerto' : 'pendente',
      tentativa_id: body.tentativa_id,
      metodo: 'pix',
      qr_code: bodies.length === 1 ? null : 'PIX-UNIT-ONLY',
    }
    await route.fulfill({ json: state })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Aguardando confirmação.' })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^Cartão/ })).toHaveCount(0)
  // Mesmo que o SDK identifique outra sessão, a retomada repete o corpo original.
  await page.evaluate(() => {
    window.MP_DEVICE_SESSION_ID = 'other-device-unit'
  })
  await page.getByRole('button', { name: 'Retomar a mesma tentativa' }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(bodies).toHaveLength(2)
  expect(bodies[0]).toEqual(bodies[1])
})

test('Apple Pay só aparece habilitado e compatível e envia o token do SDK', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.ApplePaySession = { canMakePayments: () => true }
  })
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({
      json: {
        ...configuration,
        apple_pay: {
          enabled: true,
          merchant_id: 'merchant.unit',
          certificate_hash: 'hash-unit',
          domain: '127.0.0.1',
        },
      },
    })
  )
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({ json: { ...initial, status: 'pago' } })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /^Apple Pay/ }).click()
  await page
    .getByRole('button', { name: 'Pagar com Apple Pay', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Pagamento confirmado.' })
  ).toBeVisible()
  expect(body).toMatchObject({
    metodo: 'apple_pay',
    token: 'unit-apple-token',
    payment_method_id: 'visa',
  })
})

test('SDK indisponível tem recuperação e permite escolher Pix', async ({
  page,
}) => {
  await page.route('https://sdk.mercadopago.com/js/v2', (route) =>
    route.abort()
  )
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /^Cartão/ }).click()
  await expect(
    page.getByText('Não foi possível carregar este meio de pagamento.')
  ).toBeVisible()
  await page.getByRole('button', { name: /^Pix/ }).click()
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(body.device_id).toBe('device-collector-unit')
})

test('SDK V2 inicia no Pix, é reutilizado pelo cartão e envia o Device ID atual', async ({ page }) => {
  const scripts = []
  page.on('request', (req) => {
    if (req.url() === 'https://sdk.mercadopago.com/js/v2') scripts.push(req.url())
  })
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await expect.poll(() => page.evaluate(() => window.testSdkInstances)).toBe(1)
  await expect(page.locator('script#mercadopago-sdk')).toHaveAttribute('src', 'https://sdk.mercadopago.com/js/v2')
  await expect(page.locator('script#mercadopago-sdk')).toHaveAttribute('data-estado', 'pronto')
  await expect(page.locator('script[src="https://sdk.mercadopago.com/js/v2"]')).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => window.MP_DEVICE_SESSION_ID)).toBe('device-collector-unit')
  await dados(page)
  await page.getByRole('button', { name: /^Cartão/ }).click()
  await expect(page.getByLabel('Nome no cartão')).toBeVisible()
  await page.getByRole('button', { name: /^Pix/ }).click()
  await page.evaluate(() => {
    window.MP_DEVICE_SESSION_ID = 'device-latest-unit'
  })
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(body).toMatchObject({ metodo: 'pix', device_id: 'device-latest-unit' })
  expect(await page.evaluate(() => window.testSdkInstances)).toBe(1)
  expect(scripts).toHaveLength(1)
  const stored = await page.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage })
  )
  expect(stored).not.toContain('device-latest-unit')
})

test('Pix aguarda o SDK oficial inicializar antes do POST sem duplicar o pedido', async ({ page }) => {
  let sdkPendente
  await page.route('https://sdk.mercadopago.com/js/v2', (route) => { sdkPendente = route })
  const envios = []
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    envios.push(route.request().postDataJSON())
    expect(await page.evaluate(() => window.testSdkInstances)).toBe(1)
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71', { waitUntil: 'domcontentloaded' })
  await expect.poll(() => Boolean(sdkPendente)).toBe(true)
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).evaluate((button) => {
    button.click()
    button.click()
  })
  await expect(page.getByRole('button', { name: 'Gerando Pix…' })).toBeDisabled()
  expect(envios).toHaveLength(0)
  await sdkPendente.fulfill({
    contentType: 'application/javascript',
    body: `window.MercadoPago = class {
      constructor() { window.testSdkInstances = (window.testSdkInstances || 0) + 1 }
    }`,
  })
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(envios).toHaveLength(1)
  expect(envios[0]).toMatchObject({ metodo: 'pix', device_id: 'device-collector-unit' })
})

test('SDK e coletor lentos têm prazo em paralelo e mantêm o Pix disponível', async ({ page }) => {
  await page.clock.install()
  let sdkPendente
  await page.route('https://sdk.mercadopago.com/js/v2', (route) => { sdkPendente = route })
  let coletas = 0
  await page.route('https://www.mercadopago.com/v2/security.js', (route) => {
    coletas++
    return route.fulfill({ contentType: 'application/javascript', body: '/* sem identificador */' })
  })
  let envios = 0
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    envios++
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71', { waitUntil: 'domcontentloaded' })
  await expect.poll(() => Boolean(sdkPendente)).toBe(true)
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByRole('button', { name: 'Gerando Pix…' })).toBeDisabled()
  expect(envios).toBe(0)
  await page.clock.runFor(20100)
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(envios).toBe(1)
  expect(coletas).toBe(1)
  await sdkPendente.abort()
})

test('botão recarregar formulário recupera cartão após falha do SDK oficial', async ({ page }) => {
  let downloads = 0
  await page.route('https://sdk.mercadopago.com/js/v2', (route) => {
    downloads++
    return downloads <= 2 ? route.abort() : route.fallback()
  })
  await page.goto('/checkout/71')
  await expect.poll(() => downloads).toBe(1)
  await dados(page)
  await page.getByRole('button', { name: /^Cartão/ }).click()
  await expect(page.getByText('Não foi possível carregar este meio de pagamento.')).toBeVisible()
  await page.getByRole('button', { name: 'Recarregar formulário' }).click()
  await expect(page.getByLabel('Nome no cartão')).toBeVisible()
  expect(downloads).toBe(3)
  expect(await page.evaluate(() => window.testSdkInstances)).toBe(1)
})

test('Device ID aguarda coleta após onload e bloqueia cliques repetidos', async ({ page }) => {
  let coletas = 0
  await page.route('https://www.mercadopago.com/v2/security.js', (route) => {
    coletas++
    return route.fulfill({
      contentType: 'application/javascript',
      body: `window.collectorReady = true;
        window.finishDeviceCollection = () => { window.MP_DEVICE_SESSION_ID = 'device-delayed-unit' }`,
    })
  })
  const writes = []
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await expect.poll(() => page.evaluate(() => window.collectorReady)).toBe(true)
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).evaluate((button) => {
    button.click()
    button.click()
  })
  await expect(page.getByRole('button', { name: 'Gerando Pix…' })).toBeDisabled()
  expect(writes).toHaveLength(0)
  await page.evaluate(() => window.finishDeviceCollection())
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0].device_id).toBe('device-delayed-unit')
  expect(coletas).toBe(1)
})

test('coletor bloqueado mantém Pix funcionando sem identificador inventado', async ({ page }) => {
  await page.route('https://www.mercadopago.com/v2/security.js', (route) => route.abort())
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(body).not.toHaveProperty('device_id')
})

test('coletor sem identificador termina a espera e permite Pix', async ({ page }) => {
  await page.route('https://www.mercadopago.com/v2/security.js', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '/* sem identificador */' })
  )
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible({ timeout: 10000 })
  expect(body).not.toHaveProperty('device_id')
})

test('sem Public Key mantém Pix e informa indisponibilidade do cartão', async ({
  page,
}) => {
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({ json: { ...configuration, public_key: null } })
  )
  await page.goto('/checkout/71')
  await dados(page)
  await expect(page.getByRole('button', { name: /^Cartão/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Gerar Pix de/ })).toBeVisible()
})

test('backend anterior continua recebendo o contrato sem device_id durante o deploy', async ({ page }) => {
  const anterior = { ...configuration }
  delete anterior.device_id_enabled
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({ json: anterior })
  )
  let body
  await page.route(`${API}/pedido/71/pagamento`, async (route) => {
    body = route.request().postDataJSON()
    await route.fulfill({
      json: { ...initial, status: 'pendente', metodo: 'pix', qr_code: 'PIX-UNIT-ONLY' },
    })
  })
  await page.goto('/checkout/71')
  await expect.poll(() => page.evaluate(() => window.testSdkInstances)).toBe(1)
  await dados(page)
  await page.getByRole('button', { name: /Gerar Pix de/ }).click()
  await expect(page.getByText('Seu Pix está pronto.')).toBeVisible()
  expect(body).toMatchObject({ metodo: 'pix', uuid_client: uuid })
  expect(body).not.toHaveProperty('device_id')
})

test('checkout respeita movimento reduzido e mantém Pix e confirmação visíveis em 320 px', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 760 })
  let state = {
    ...initial,
    status: 'pendente',
    metodo: 'pix',
    qr_code: 'PIX-UNIT-ONLY',
  }
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({ json: state })
  )
  await page.goto('/checkout/71')
  await expect(
    page.getByRole('heading', { name: 'Seu Pix está pronto.' })
  ).toBeVisible()
  await noOverflow(page)
  await expect(page.locator('.checkout-pix')).toHaveCSS(
    'animation-name',
    'none'
  )
  await expect(page.locator('.checkout-pix svg')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)'
  )
  expect(
    await page.locator('.checkout-pix svg').getAttribute('viewBox')
  ).toBeTruthy()
  state = { ...state, status: 'pago' }
  await page
    .getByRole('button', { name: 'Consultar pagamento', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Pagamento confirmado.' })
  ).toBeVisible()
  await expect(page.locator('.checkout-confirmed')).toHaveCSS(
    'animation-name',
    'none'
  )
  await expect(page.locator('.checkout-stamp')).toHaveCSS('opacity', '1')
  await noOverflow(page)
})
