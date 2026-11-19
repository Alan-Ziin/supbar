import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'
import { Buffer } from 'node:buffer'

const API = 'https://supbar.onrender.com'
const URL_FOTO =
  'https://res.cloudinary.com/unit-cloud/image/upload/v1/supbar/produtos/1/new.webp'
const URL_ANTIGA =
  'https://res.cloudinary.com/unit-cloud/image/upload/v1/supbar/produtos/1/old.webp'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABgAAAAgCAIAAACHPC9vAAAAJ0lEQVR4nGP86TmHgRqAiSqmjBo0atCoQaMGjRo0atCoQaMGDbhBADSPAh6goT08AAAAAElFTkSuQmCC',
  'base64'
)
const photo = { name: 'foto.png', mimeType: 'image/png', buffer: png }
const produto = {
  id: 1,
  nome: 'Água mineral',
  preco: '6.00',
  tipo: 'Bebidas',
  disponivel: true,
  imagem_url: null,
}

test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route('https://res.cloudinary.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png })
  )
  await page.route(`${API}/dono/verificar`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes/sair`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes`, (route) =>
    route.fulfill({ json: ownerSessionResponse })
  )
})

async function abrir(page) {
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-unit-only')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page
    .getByRole('button', { name: 'Gerenciar foto de Água mineral' })
    .click()
  return page.getByRole('dialog', { name: 'Foto de Água mineral', exact: true })
}

test('dono envia, troca e remove foto sem excluir o produto', async ({
  page,
}) => {
  let current = { ...produto }
  let uploads = 0,
    removals = 0
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [current] })
  )
  await page.route(`${API}/dono/cardapio/1/imagem`, (route) => {
    expect(route.request().headers().authorization).toBe(
      `Bearer ${OWNER_TEST_TOKEN}`
    )
    expect(route.request().headers()['content-type']).toContain(
      'multipart/form-data; boundary='
    )
    const body = route.request().postDataBuffer().toString('latin1')
    expect(body).toContain('name="arquivo"; filename="foto.png"')
    expect(body).toContain('name="imagem_atual"')
    if (uploads) expect(body).toContain(URL_FOTO)
    current = { ...current, imagem_url: uploads++ ? URL_ANTIGA : URL_FOTO }
    return route.fulfill({ json: current })
  })
  await page.route(`${API}/dono/cardapio/1/imagem/remover`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ imagem_atual: URL_ANTIGA })
    current = { ...current, imagem_url: null }
    removals++
    return route.fulfill({ json: current })
  })
  const dialog = await abrir(page)
  await expect(
    dialog.getByText('Este produto ainda não tem foto.', { exact: true })
  ).toBeVisible()
  await dialog.locator('input[type="file"]').setInputFiles(photo)
  await expect(
    dialog.getByRole('img', { name: 'Prévia da nova foto' })
  ).toBeVisible()
  expect(uploads).toBe(0)
  await dialog.getByRole('button', { name: 'Salvar foto', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('Foto salva!')
  await expect(
    dialog.getByRole('img', { name: 'Foto de Água mineral' })
  ).toHaveAttribute('src', URL_FOTO)
  await dialog.locator('input[type="file"]').setInputFiles(photo)
  await dialog.getByRole('button', { name: 'Salvar foto', exact: true }).click()
  await expect(
    dialog.getByRole('img', { name: 'Foto de Água mineral' })
  ).toHaveAttribute('src', URL_ANTIGA)
  await dialog
    .getByRole('button', { name: 'Remover foto', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Manter foto', exact: true }).click()
  expect(removals).toBe(0)
  await dialog
    .getByRole('button', { name: 'Remover foto', exact: true })
    .click()
  await dialog
    .getByRole('button', { name: 'Confirmar remoção', exact: true })
    .click()
  await expect(dialog.getByRole('status')).toContainText(
    'O produto continua no cardápio.'
  )
  await expect(
    dialog.getByText('Este produto ainda não tem foto.', { exact: true })
  ).toBeVisible()
  await dialog
    .getByRole('button', { name: 'Fechar', exact: true })
    .last()
    .click()
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
  expect(uploads).toBe(2)
  expect(removals).toBe(1)
})

test('fechar descarta seleção e arquivos inadequados são barrados antes do envio', async ({
  page,
}) => {
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [produto] })
  )
  let uploads = 0
  await page.route(`${API}/dono/cardapio/1/imagem`, (route) => {
    uploads++
    return route.fulfill({ json: produto })
  })
  let dialog = await abrir(page)
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'foto.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg/>'),
  })
  await expect(dialog.getByRole('alert')).toContainText('JPEG, PNG ou WebP')
  await expect(
    dialog.getByRole('button', { name: 'Salvar foto', exact: true })
  ).toBeDisabled()
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'grande.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  })
  await expect(dialog.getByRole('alert')).toContainText('no máximo 5 MB')
  await dialog.locator('input[type="file"]').setInputFiles(photo)
  await dialog
    .getByRole('button', { name: 'Fechar', exact: true })
    .last()
    .click()
  await page
    .getByRole('button', { name: 'Gerenciar foto de Água mineral' })
    .click()
  dialog = page.getByRole('dialog', {
    name: 'Foto de Água mineral',
    exact: true,
  })
  await expect(
    dialog.getByRole('img', { name: 'Prévia da nova foto' })
  ).toHaveCount(0)
  expect(uploads).toBe(0)
})

test('envio pendente bloqueia fechamento e clique duplo não repete upload', async ({
  page,
}) => {
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [produto] })
  )
  let uploads = 0,
    liberar
  const pendente = new Promise((resolve) => {
    liberar = resolve
  })
  await page.route(`${API}/dono/cardapio/1/imagem`, async (route) => {
    uploads++
    await pendente
    return route.fulfill({ json: { ...produto, imagem_url: URL_FOTO } })
  })
  const dialog = await abrir(page)
  await dialog.locator('input[type="file"]').setInputFiles(photo)
  await dialog
    .getByRole('button', { name: 'Salvar foto', exact: true })
    .evaluate((button) => {
      button.click()
      button.click()
    })
  await expect(dialog.getByRole('status')).toContainText('Enviando foto')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Fechar', exact: true }).last()
  ).toBeDisabled()
  liberar()
  await expect(dialog.getByRole('status')).toContainText('Foto salva')
  expect(uploads).toBe(1)
})

test('resposta perdida confere o servidor sem repetir upload automaticamente', async ({
  page,
}) => {
  let current = { ...produto },
    uploads = 0
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [current] })
  )
  await page.route(`${API}/dono/cardapio/1/imagem`, (route) => {
    current = { ...current, imagem_url: URL_FOTO }
    uploads++
    return route.abort('failed')
  })
  const dialog = await abrir(page)
  await dialog.locator('input[type="file"]').setInputFiles(photo)
  await dialog.getByRole('button', { name: 'Salvar foto', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(
    'A lista foi atualizada'
  )
  await expect(
    dialog.getByRole('img', { name: 'Foto de Água mineral' })
  ).toHaveAttribute('src', URL_FOTO)
  await expect(
    dialog.getByRole('button', { name: 'Salvar foto', exact: true })
  ).toBeDisabled()
  expect(uploads).toBe(1)
})

test('foto aparece no cardápio, no detalhe e após recarregar', async ({
  page,
}) => {
  await page.route(`${API}/clientes`, (route) =>
    route.fulfill({ json: { uuid: 'cliente-do-teste' } })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({ json: [{ ...produto, imagem_url: URL_FOTO }] })
  )
  await page.goto('/')
  await expect(
    page.getByRole('img', { name: 'Foto de Água mineral', exact: true })
  ).toHaveAttribute('src', URL_FOTO)
  await page
    .getByRole('button', { name: 'Ver detalhes de Água mineral' })
    .click()
  const dialog = page.getByRole('dialog', {
    name: 'Detalhes do item',
    exact: true,
  })
  await expect(
    dialog.getByRole('img', { name: 'Foto de Água mineral' })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('img', { name: 'Foto de Água mineral', exact: true })
  ).toHaveAttribute('src', URL_FOTO)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})

test('imagem indisponível mantém o produto utilizável com ilustração de reserva', async ({
  page,
}) => {
  await page.route(`${API}/clientes`, (route) =>
    route.fulfill({ json: { uuid: 'cliente-do-teste' } })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({ json: [{ ...produto, imagem_url: URL_FOTO }] })
  )
  await page.route(URL_FOTO, (route) => route.abort('failed'))
  await page.goto('/')
  const details = page.getByRole('button', {
    name: 'Ver detalhes de Água mineral',
  })
  await details.scrollIntoViewIfNeeded()
  await expect(details.locator('svg.product-art')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
})

test('foto fica dentro da moldura e alinhada ao conteúdo em todas as larguras', async ({
  page,
}) => {
  await page.route(`${API}/clientes`, (route) =>
    route.fulfill({ json: { uuid: 'cliente-do-teste' } })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({ json: [{ ...produto, imagem_url: URL_FOTO }] })
  )
  await page.goto('/')
  const card = page.locator('.product-card').first()
  await expect(card.locator('img.product-photo')).toHaveAttribute(
    'src',
    URL_FOTO
  )
  for (const width of [320, 390, 487, 650, 651, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await card.scrollIntoViewIfNeeded()
    const sizes = await card.evaluate((element) => {
      const rect = (selector) =>
        element.querySelector(selector).getBoundingClientRect().toJSON()
      return {
        frame: rect('.product-picture'),
        photo: rect('img.product-photo'),
        summary: rect('.product-summary'),
        bottom: rect('.product-bottom'),
      }
    })
    expect(
      sizes.photo.left,
      `${width}px: borda esquerda`
    ).toBeGreaterThanOrEqual(sizes.frame.left - 1)
    expect(sizes.photo.right, `${width}px: borda direita`).toBeLessThanOrEqual(
      sizes.frame.right + 1
    )
    expect(
      sizes.photo.top,
      `${width}px: borda superior`
    ).toBeGreaterThanOrEqual(sizes.frame.top - 1)
    expect(
      sizes.photo.bottom,
      `${width}px: borda inferior`
    ).toBeLessThanOrEqual(sizes.frame.bottom + 1)
    expect(
      sizes.photo.bottom,
      `${width}px: distância dos controles`
    ).toBeLessThanOrEqual(sizes.bottom.top + 1)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
  }
})
