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
        {
          id: 1,
          nome: 'Água mineral',
          preco: '6.00',
          tipo: 'Bebidas',
          disponivel: true,
        },
        {
          id: 2,
          nome: 'Combo da festa',
          preco: '30.00',
          tipo: 'Combos',
          disponivel: true,
        },
      ],
    })
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
})

async function capture(page, name, testInfo) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.images].map((img) => img.decode().catch(() => {}))
    )
  })
  await page.screenshot({
    path: `docs/capturas/${name}-${testInfo.project.name}.png`,
    scale: 'css',
    animations: 'disabled',
  })
}

test('cardápio simplificado mantém ajuda discreta, categorias e busca', async ({
  page,
}, testInfo) => {
  await expect(
    page.getByRole('heading', { name: 'FAÇA SEU PEDIDO.', exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('O que vai sair hoje?', { exact: true })
  ).toHaveCount(0)
  await expect(page.locator('.benefits-strip')).toHaveCount(0)
  for (const text of [
    'Compra sem cadastro',
    'Pagamento via Mercado Pago',
    'QR Code para retirar',
  ]) {
    await expect(page.getByText(text, { exact: true })).toHaveCount(0)
  }
  // O hero aprovado no redesign ocupa a primeira dobra em algumas alturas.
  await page
    .getByRole('button', { name: 'Como pedir', exact: true })
    .scrollIntoViewIfNeeded()
  await expect(
    page.getByRole('button', { name: 'Como pedir', exact: true })
  ).toBeInViewport()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await capture(page, 'cardapio-inicio', testInfo)

  await page.getByRole('button', { name: /^Combos/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Combo da festa', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await page.getByRole('searchbox').fill('agua')
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Combo da festa', exact: true })
  ).toHaveCount(0)
})

test('ajuda abre centralizada, explica o fluxo e fecha devolvendo o foco', async ({
  page,
}, testInfo) => {
  const help = page.getByRole('button', { name: 'Como pedir', exact: true })
  await help.click()
  const dialog = page.getByRole('dialog', { name: 'Como pedir', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await expect(dialog).toContainText('Criar pedido')
  await expect(dialog).toContainText('Pagar pedido')
  await expect(dialog).toContainText('Mercado Pago')
  await expect(dialog).toContainText('Quando o pagamento for confirmado')
  await expect(dialog).toContainText('Ampliar QR Code')
  const position = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return {
      x: rect.x + rect.width / 2 - innerWidth / 2,
      y: rect.y + rect.height / 2 - innerHeight / 2,
    }
  })
  expect(Math.abs(position.x)).toBeLessThan(2)
  expect(Math.abs(position.y)).toBeLessThan(2)
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
  for (const button of await dialog.getByRole('button').all()) {
    const box = await button.boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(48)
    expect(box.width).toBeGreaterThanOrEqual(48)
  }
  await capture(page, 'cardapio-como-pedir', testInfo)
  const close = dialog.getByRole('button', { name: 'Fechar', exact: true })
  const understood = dialog.getByRole('button', {
    name: 'Entendi',
    exact: true,
  })
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(understood).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()

  for (const method of ['Entendi', 'Fechar', 'Escape', 'fundo']) {
    if (method === 'Escape') await page.keyboard.press('Escape')
    else if (method === 'fundo')
      await page.locator('.dialog-backdrop').click({ position: { x: 3, y: 3 } })
    else await dialog.getByRole('button', { name: method, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(help).toBeFocused()
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
    if (method !== 'fundo') await help.click()
  }
})

test('botão do hero leva aos produtos e preserva o carrinho', async ({
  page,
}) => {
  const heroButton = page.getByRole('button', {
    name: 'Ver cardápio',
    exact: true,
  })
  const hero = await page.locator('.hero-image-wrap').boundingBox()
  const button = await heroButton.boundingBox()
  // o botão fica dentro do hero (texto à esquerda no desktop, embaixo no celular)
  expect(button.x).toBeGreaterThanOrEqual(hero.x)
  expect(button.x + button.width).toBeLessThanOrEqual(hero.x + hero.width)
  expect(button.y).toBeGreaterThanOrEqual(hero.y)
  expect(button.y + button.height).toBeLessThanOrEqual(hero.y + hero.height)
  expect(button.height).toBeGreaterThanOrEqual(48)
  await page
    .getByRole('button', {
      name: 'Adicionar uma unidade de Água mineral',
      exact: true,
    })
    .first()
    .click()
  await heroButton.click()
  const title = page.getByRole('heading', {
    name: 'FAÇA SEU PEDIDO.',
    exact: true,
  })
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport()
  await expect
    .poll(async () => {
      const heading = await title.boundingBox()
      const header = await page.locator('.site-header').boundingBox()
      return heading.y >= header.y + header.height - 1
    })
    .toBe(true)
  await expect(
    page.getByRole('button', { name: 'Abrir carrinho, 1 itens', exact: true })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Abrir carrinho, 1 itens', exact: true })
  ).toBeVisible()
})

test('ajuda e atalhos funcionam em tela estreita com movimento reduzido', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Ver cardápio', exact: true }).click()
  const title = page.getByRole('heading', {
    name: 'FAÇA SEU PEDIDO.',
    exact: true,
  })
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport()
  await page.getByRole('button', { name: 'Como pedir', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Como pedir', exact: true })
  await dialog.getByRole('button', { name: 'Entendi', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
