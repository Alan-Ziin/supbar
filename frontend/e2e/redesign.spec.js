import { test, expect } from '@playwright/test'

const API = 'https://supbar.onrender.com'

test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/clientes`, (route) =>
    route.fulfill({ json: { uuid: 'cliente-do-teste' } })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({
      json: [
        { id: 1, nome: 'Água mineral', preco: '6.00', tipo: 'Bebidas' },
        { id: 2, nome: 'Combo da festa', preco: '30.00', tipo: 'Combos' },
      ],
    })
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

async function capture(page, name, testInfo) {
  await page.screenshot({
    path: `docs/capturas/redesign-${name}-${testInfo.project.name}.png`,
    scale: 'css',
    animations: 'disabled',
  })
}

test('novo hero, produtos e carrinho seguem o patch em desktop e celular', async ({
  page,
}, testInfo) => {
  await capture(page, 'inicio', testInfo)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Como pedir', exact: true })
  ).toHaveCount(1)
  await page.getByRole('button', { name: 'Ver cardápio', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'FAÇA SEU PEDIDO.', exact: true })
  ).toBeFocused()
  await capture(page, 'cardapio', testInfo)
  await page
    .getByRole('button', {
      name: 'Adicionar uma unidade de Água mineral',
      exact: true,
    })
    .first()
    .click()
  const mobileBar = page.locator('.mobile-cart-bar')
  if (await mobileBar.isVisible()) {
    const bar = await mobileBar.boundingBox()
    const nav = await page.locator('.mobile-nav').boundingBox()
    expect(bar.y + bar.height).toBeLessThan(nav.y)
    await mobileBar.click()
  } else {
    await page
      .getByRole('button', { name: 'Abrir carrinho, 1 itens', exact: true })
      .click()
  }
  const dialog = page.getByRole('dialog', { name: 'Seu carrinho', exact: true })
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Criar pedido', exact: true })
  ).toHaveCSS('background-color', 'rgb(249, 73, 156)')
  await capture(page, 'carrinho', testInfo)
  for (const control of await dialog
    .locator('.quantity-control button')
    .all()) {
    const bounds = await control.boundingBox()
    expect(bounds.width).toBeGreaterThanOrEqual(48)
    expect(bounds.height).toBeGreaterThanOrEqual(48)
  }
  await expect(
    dialog.getByRole('button', { name: 'Criar pedido', exact: true })
  ).toHaveCSS('background-color', 'rgb(249, 73, 156)')
  await expect(
    dialog.getByRole('button', { name: 'Criar pedido', exact: true })
  ).toHaveCSS('color', 'rgb(14, 14, 14)')
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.locator('.site-footer').scrollIntoViewIfNeeded()
  await capture(page, 'rodape', testInfo)
})

test('não há transbordamento em 320 px com movimento reduzido', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const metrics = await page.evaluate(() => ({
    width: innerWidth,
    scroll: document.documentElement.scrollWidth,
    elements: [...document.querySelectorAll('body *')]
      .filter((el) => {
        if (
          !el.getClientRects().length ||
          el.closest('.marquee-track, .dialog-backdrop')
        )
          return false
        const rect = el.getBoundingClientRect()
        return rect.right > innerWidth + 1 || rect.left < -1
      })
      .map((el) => ({
        class: el.className.baseVal ?? el.className,
        width: el.getBoundingClientRect().width,
        left: el.getBoundingClientRect().left,
        right: el.getBoundingClientRect().right,
      }))
      .slice(0, 16),
  }))
  await testInfo.attach('layout-320', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  })
  await capture(page, '320', testInfo)
  expect(metrics.scroll, JSON.stringify(metrics)).toBeLessThanOrEqual(
    metrics.width
  )
  for (const width of [360, 650, 651, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `Largura de ${width} px`
    ).toBeLessThanOrEqual(width)
  }
})

test('sem acesso ao Google Fonts o conteúdo e os controles continuam acessíveis', async ({
  page,
}) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.setViewportSize({ width: 320, height: 568 })
  await page.reload()
  await page.evaluate(() => document.fonts.ready)
  await expect(
    page.getByRole('heading', { name: 'Sua próxima rodada começa aqui.' })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Ver cardápio', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'FAÇA SEU PEDIDO.', exact: true })
  ).toBeFocused()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})

test('pausa o movimento contínuo sem esconder o cardápio e retoma por ação explícita', async ({
  page,
}) => {
  await page
    .getByRole('button', { name: 'Pausar animações', exact: true })
    .click()
  await expect(page.locator('.marquee-track')).toHaveCSS(
    'animation-play-state',
    'paused'
  )
  await expect(page.locator('.hero-stamp')).toHaveCSS(
    'animation-play-state',
    'paused'
  )
  await expect(page.locator('.product-card').first()).toHaveCSS('opacity', '1')
  await page
    .getByRole('button', { name: 'Retomar animações', exact: true })
    .click()
  await page.mouse.move(0, 250)
  await expect(page.locator('.marquee-track')).toHaveCSS(
    'animation-play-state',
    'running'
  )
})

test('o novo carrinho preserva criação do pedido e abertura do checkout', async ({
  page,
}) => {
  let created = false
  const writes = []
  await page.route(`${API}/pedido`, async (route) => {
    writes.push({
      path: '/pedido',
      method: route.request().method(),
      body: route.request().postDataJSON(),
    })
    created = true
    await route.fulfill({ json: { pedido_id: 99, total: '6.00' } })
  })
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({
      json: created
        ? [
            {
              id: 99,
              total: '6.00',
              status: 'criado',
              status_pagamento: 'aguardando_pagamento',
              itens: [{ nome: 'Água mineral', quantidade: 1 }],
            },
          ]
        : [],
    })
  )
  await page.route(`${API}/pedido/99/checkout`, async (route) => {
    writes.push({
      path: '/pedido/99/checkout',
      method: route.request().method(),
      body: route.request().postDataJSON(),
    })
    await route.fulfill({
      json: { checkout_url: 'https://checkout.supbar.test/pagar' },
    })
  })
  await page.route('https://checkout.supbar.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<title>Checkout de teste</title>',
    })
  )
  await page
    .getByRole('button', {
      name: 'Adicionar uma unidade de Água mineral',
      exact: true,
    })
    .first()
    .click()
  await page
    .getByRole('button', { name: 'Abrir carrinho, 1 itens', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Seu carrinho', exact: true })
    .getByRole('button', { name: 'Criar pedido', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Seus pedidos.', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Abrir carrinho, 0 itens', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pagar pedido', exact: true }).click()
  await expect(page).toHaveURL('https://checkout.supbar.test/pagar')
  expect(writes).toEqual([
    {
      path: '/pedido',
      method: 'POST',
      body: {
        uuid_client: 'cliente-do-teste',
        itens: [{ item_id: 1, quantidade: 1 }],
      },
    },
    {
      path: '/pedido/99/checkout',
      method: 'POST',
      body: { uuid_client: 'cliente-do-teste' },
    },
  ])
})

test('pedido pago mantém QR ampliável e legível após o redesign', async ({
  page,
}, testInfo) => {
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({
      json: [
        {
          id: 99,
          total: '6.00',
          status: 'criado',
          status_pagamento: 'pago',
          codigo_retirada: 'retirada-do-teste',
          itens: [{ nome: 'Água mineral', quantidade: 1 }],
        },
      ],
    })
  )
  await page.reload()
  const nav = page.getByRole('navigation', { name: 'Navegação no celular' })
  if (await nav.isVisible())
    await nav.getByRole('button', { name: /Pedidos/ }).click()
  else await page.getByRole('button', { name: /^Meus pedidos/ }).click()
  await page
    .getByRole('button', { name: 'Ampliar QR Code', exact: true })
    .click()
  const qr = page.getByRole('dialog', { name: 'QR de retirada', exact: true })
  await expect(qr).toBeVisible()
  await expect(qr.getByText('Pedido #99 · pagamento confirmado')).toBeVisible()
  await capture(page, 'qr', testInfo)
  await qr.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(qr).toHaveCount(0)
})
