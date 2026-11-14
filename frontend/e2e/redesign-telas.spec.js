import { test, expect } from '@playwright/test'

const API = 'https://supbar.onrender.com'
const orders = [
  {
    id: 101,
    total: '12.50',
    status: 'criado',
    status_pagamento: 'aguardando_pagamento',
    itens: [{ nome: 'Água mineral', quantidade: 2, preco_unitario: '6.25' }],
  },
  {
    id: 102,
    total: '85.00',
    status: 'criado',
    status_pagamento: 'pago',
    codigo_retirada: 'retirada-ficticia-102',
    itens: [
      {
        nome: 'Combo: vodka + energético',
        quantidade: 1,
        preco_unitario: '85.00',
      },
    ],
  },
  {
    id: 103,
    total: '6.25',
    status: 'retirado',
    status_pagamento: 'pago',
    codigo_retirada: 'retirada-ficticia-103',
    itens: [{ nome: 'Água mineral', quantidade: 1, preco_unitario: '6.25' }],
  },
]

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('uuid_cliente', 'cliente-do-teste')
    localStorage.setItem('supbar.aba.v1', 'pedidos')
  })
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/cardapio`, (route) => route.fulfill({ json: [] }))
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: orders })
  )
})

async function capture(page, name, testInfo) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: `docs/capturas/${name}-${testInfo.project.name}.png`,
    fullPage: (await page.getByRole('dialog').count()) === 0,
    scale: 'css',
    animations: 'disabled',
  })
}
async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
}

test('pedidos preservam os três estados e só o pago disponível exibe QR', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Seus pedidos.' })
  ).toBeVisible()
  await expect(page.locator('.order-card')).toHaveCount(3)
  await expect(page.locator('.pickup-code svg')).toHaveCount(1)
  await expect(page.locator('.order-paid .status-label')).toHaveCSS(
    'background-color',
    'rgb(249, 73, 156)'
  )
  await expect(
    page.getByRole('button', { name: 'Pagar pedido', exact: true })
  ).toHaveCSS('background-color', 'rgb(249, 73, 156)')
  await expect(page.locator('.collected-note')).toContainText('Pedido retirado')
  await noOverflow(page)
  await capture(page, 'pedidos-estados', testInfo)
  await page
    .getByRole('button', { name: 'Pausar animações', exact: true })
    .click()
  await expect(page.locator('.order-card').first()).toHaveCSS(
    'animation-name',
    'none'
  )
  await page.setViewportSize({ width: 320, height: 760 })
  await noOverflow(page)
  await page
    .getByRole('button', { name: 'Ampliar QR Code', exact: true })
    .click()
  const dialog = page.getByRole('dialog', {
    name: 'QR de retirada',
    exact: true,
  })
  await expect(dialog.locator('.qr-paid-label')).toHaveCSS(
    'background-color',
    'rgb(249, 73, 156)'
  )
  await expect(dialog.locator('.qr-expanded-code')).toHaveCSS(
    'border-top-width',
    '2px'
  )
  await expect(dialog.locator('.qr-expanded-code')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)'
  )
  await noOverflow(page)
  await capture(page, 'qr-320', testInfo)
  await page.setViewportSize({ width: 760, height: 360 })
  await expect(
    dialog.getByRole('button', { name: 'Fechar', exact: true })
  ).toBeInViewport()
  await expect(dialog.locator('.qr-expanded-code svg')).toBeInViewport({
    ratio: 1,
  })
  await noOverflow(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('estado vazio mantém convite e botão legíveis sem animações', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.goto('/')
  const explore = page.getByRole('button', {
    name: 'Explorar o cardápio',
    exact: true,
  })
  await expect(explore).toBeVisible()
  await expect(explore).toHaveCSS('color', 'rgb(14, 14, 14)')
  await expect(explore).toHaveCSS('background-color', 'rgb(249, 73, 156)')
  await capture(page, 'pedidos-vazio', testInfo)
  await explore.click()
  await expect(
    page.getByRole('heading', { name: 'FAÇA SEU PEDIDO.' })
  ).toBeVisible()
})
