import { test, expect } from '@playwright/test'

const API = 'https://supbar.onrender.com'
const products = [
  { id: 1, nome: 'Água mineral', preco: '2.50', tipo: 'Bebidas' },
  { id: 2, nome: 'Combo da festa', preco: '20.00', tipo: 'Combos' },
  { id: 3, nome: 'Cerveja', preco: '8.00', tipo: 'Bebidas' },
]

test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({ json: products })
  )
  await page.route(`${API}/clientes/cliente-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
})

async function iniciar(page, cart) {
  await page.addInitScript((value) => {
    localStorage.setItem('uuid_cliente', 'cliente-teste')
    localStorage.setItem('supbar.carrinho.v1', JSON.stringify(value))
  }, cart)
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
}

const card = (page, nome) =>
  page
    .locator('.product-card')
    .filter({ has: page.getByRole('heading', { name: nome, exact: true }) })

test('limite de dez soma bebidas e combos; diminuir libera uma unidade', async ({
  page,
}) => {
  await iniciar(page, { 1: 6, 2: 4 })
  for (const nome of ['Água mineral', 'Combo da festa', 'Cerveja']) {
    await expect(
      card(page, nome).getByRole('button', {
        name: `Adicionar uma unidade de ${nome}`,
        exact: true,
      })
    ).toBeDisabled()
  }
  await card(page, 'Água mineral')
    .getByRole('button', {
      name: 'Remover uma unidade de Água mineral',
      exact: true,
    })
    .click()
  const combo = card(page, 'Combo da festa').getByRole('button', {
    name: 'Adicionar uma unidade de Combo da festa',
    exact: true,
  })
  await expect(combo).toBeEnabled()
  await combo.click()
  await expect(combo).toBeDisabled()
  await expect(card(page, 'Água mineral').locator('.qty-value')).toHaveText('5')
  await expect(card(page, 'Combo da festa').locator('.qty-value')).toHaveText(
    '5'
  )
})

test('detalhe limita a seleção ao espaço restante de todo o pedido', async ({
  page,
}) => {
  await iniciar(page, { 1: 8 })
  await page
    .getByRole('button', {
      name: 'Ver detalhes de Combo da festa',
      exact: true,
    })
    .click()
  const dialog = page.getByRole('dialog', {
    name: 'Detalhes do item',
    exact: true,
  })
  const plus = dialog.getByRole('button', {
    name: 'Adicionar uma unidade de Combo da festa',
    exact: true,
  })
  await plus.click()
  await expect(plus).toBeDisabled()
  await expect(dialog.locator('.qty-value')).toHaveText('2')
  await dialog.getByRole('button', { name: /Adicionar ·/ }).click()
  await expect(card(page, 'Combo da festa').locator('.qty-value')).toHaveText(
    '2'
  )
  await page
    .getByRole('button', { name: 'Ver detalhes de Cerveja', exact: true })
    .click()
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Limite no carrinho', exact: true })
  ).toBeDisabled()
})

test('carrinho antigo é ajustado ao limite e o envio contém no máximo dez unidades', async ({
  page,
}) => {
  let payload
  await page.route(`${API}/pedido`, (route) => {
    payload = route.request().postDataJSON()
    return route.fulfill({ json: { pedido_id: 77, total: '25.00' } })
  })
  await iniciar(page, { 1: 20, 2: 20 })
  await expect(card(page, 'Água mineral').locator('.qty-value')).toHaveText(
    '10'
  )
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.values(
          JSON.parse(localStorage.getItem('supbar.carrinho.v1'))
        ).reduce((sum, qty) => sum + qty, 0)
      )
    )
    .toBe(10)
  await page
    .getByRole('button', { name: 'Abrir carrinho, 10 itens', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Seu carrinho', exact: true })
  await expect(dialog).toContainText('Até 10 unidades por pedido')
  await page.reload()
  await expect(card(page, 'Água mineral').locator('.qty-value')).toHaveText(
    '10'
  )
  await page
    .getByRole('button', { name: 'Abrir carrinho, 10 itens', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Seu carrinho', exact: true })
    .getByRole('button', { name: 'Criar pedido', exact: true })
    .click()
  await expect
    .poll(() => payload?.itens.reduce((sum, item) => sum + item.quantidade, 0))
    .toBe(10)
  expect(payload.itens).toEqual([{ item_id: 1, quantidade: 10 }])
})

test('controles dentro do carrinho também respeitam o limite global', async ({
  page,
}) => {
  await iniciar(page, { 1: 6, 2: 4 })
  await page
    .getByRole('button', { name: 'Abrir carrinho, 10 itens', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Seu carrinho', exact: true })
  const plus = dialog.getByRole('button', {
    name: 'Adicionar uma unidade de Combo da festa',
    exact: true,
  })
  await expect(plus).toBeDisabled()
  await dialog
    .getByRole('button', {
      name: 'Remover uma unidade de Água mineral',
      exact: true,
    })
    .click()
  await expect(plus).toBeEnabled()
  await plus.click()
  await expect(plus).toBeDisabled()
})
