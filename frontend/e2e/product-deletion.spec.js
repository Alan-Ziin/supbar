import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const fixtures = [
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
    preco: '85.00',
    tipo: 'Combos',
    disponivel: true,
  },
  {
    id: 3,
    nome: 'Cerveja lata',
    preco: '12.00',
    tipo: 'Bebidas',
    disponivel: false,
  },
]

test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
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
async function enterOwner(page) {
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('chave-dono-ficticia')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: fixtures[0].nome, exact: true })
  ).toBeVisible()
}
function row(page, name = fixtures[0].nome) {
  return page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
}
async function openDelete(page, name = fixtures[0].nome) {
  await row(page, name)
    .getByRole('button', { name: `Excluir ${name}`, exact: true })
    .click()
  const dialog = page.getByRole('dialog', {
    name: 'Excluir produto',
    exact: true,
  })
  await expect(dialog).toContainText(name)
  await expect(dialog).toContainText(
    'Ele sairá do cardápio. Os pedidos antigos serão preservados.'
  )
  return dialog
}
async function expectTotals(page, total, available) {
  const stats = page.getByLabel('Resumo do cardápio')
  await expect(stats.locator('strong').nth(0)).toHaveText(String(total))
  await expect(stats.locator('strong').nth(1)).toHaveText(String(available))
}

test('cancelar ou fechar a confirmação não exclui nem altera a edição', async ({
  page,
}, testInfo) => {
  let posts = 0
  await page.route(`${API}/dono/cardapio**`, (route) => {
    if (route.request().method() === 'POST') posts++
    return route.fulfill({ json: fixtures })
  })
  await enterOwner(page)
  await row(page)
    .getByRole('button', { name: /^Editar/ })
    .click()
  await page.getByLabel('Nome', { exact: true }).fill('Rascunho não salvo')
  let dialog = await openDelete(page)
  await page.screenshot({
    path: `docs/capturas/excluir-produto-${testInfo.project.name}.png`,
    fullPage: false,
    scale: 'css',
  })
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  dialog = await openDelete(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(posts).toBe(0)
  await expectTotals(page, 3, 2)
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue(
    'Rascunho não salvo'
  )
})

for (const target of [fixtures[0], fixtures[2]]) {
  test(`exclui ${target.disponivel ? 'disponível' : 'pausado'}, bloqueia ações e atualiza lista, totais e formulário`, async ({
    page,
  }) => {
    let products = structuredClone(fixtures)
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    const calls = []
    await page.route(`${API}/dono/cardapio**`, async (route) => {
      const request = route.request()
      expect(request.headers().authorization).toBe(`Bearer ${OWNER_TEST_TOKEN}`)
      expect(request.headers()['x-api-key']).toBeUndefined()
      calls.push(request.method())
      if (request.method() === 'GET') return route.fulfill({ json: products })
      expect(new URL(request.url()).pathname).toBe(
        `/dono/cardapio/${target.id}/excluir`
      )
      expect(request.postData()).toBeNull()
      await gate
      products = products.filter((item) => item.id !== target.id)
      return route.fulfill({ json: { id: target.id, excluido: true } })
    })
    await enterOwner(page)
    await row(page, target.nome)
      .getByRole('button', { name: /^Editar/ })
      .click()
    const dialog = await openDelete(page, target.nome)
    await dialog
      .getByRole('button', { name: 'Excluir produto', exact: true })
      .dblclick()
    await expect(
      dialog.getByRole('button', { name: 'Excluindo...', exact: true })
    ).toBeDisabled()
    await expect(
      dialog.getByRole('button', { name: 'Fechar', exact: true })
    ).toBeDisabled()
    for (const button of await row(page, target.nome).getByRole('button').all())
      await expect(button).toBeDisabled()
    await expect(page.getByLabel('Nome', { exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
    expect(calls.filter((method) => method === 'POST')).toHaveLength(1)
    release()
    await expect(dialog).toHaveCount(0)
    await expect(row(page, target.nome)).toHaveCount(0)
    await expectTotals(page, 2, target.disponivel ? 1 : 2)
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('')
    await expect(
      page.getByRole('heading', { name: 'Cadastrar produto', exact: true })
    ).toBeVisible()
    await expect(page.getByRole('status')).toContainText('Produto excluído.')
    expect(calls).toEqual(['GET', 'POST', 'GET'])
    await expect(
      row(page, fixtures[1].nome).getByRole('button', { name: /^Pausar/ })
    ).toBeEnabled()
  })
}

test('falha de conexão após exclusão recebida é conferida sem repetir POST ou perder outra edição', async ({
  page,
}) => {
  const methods = []
  let removed = false
  await page.route(`${API}/dono/cardapio**`, (route) => {
    methods.push(route.request().method())
    if (route.request().method() === 'POST') {
      removed = true
      return route.abort()
    }
    return route.fulfill({ json: removed ? fixtures.slice(1) : fixtures })
  })
  await enterOwner(page)
  await row(page, fixtures[1].nome)
    .getByRole('button', { name: /^Editar/ })
    .click()
  await page.getByLabel('Nome', { exact: true }).fill('Manter meu rascunho')
  const dialog = await openDelete(page)
  await dialog
    .getByRole('button', { name: 'Excluir produto', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page)).toHaveCount(0)
  await expectTotals(page, 2, 1)
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue(
    'Manter meu rascunho'
  )
  expect(methods).toEqual(['GET', 'POST', 'GET'])
})

test('nova tentativa só é liberada depois de conferir que o produto continua na lista', async ({
  page,
}) => {
  let products = structuredClone(fixtures)
  let posts = 0,
    gets = 0,
    release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await page.route(`${API}/dono/cardapio**`, async (route) => {
    if (route.request().method() === 'GET') {
      gets++
      if (gets === 2) await gate
      return route.fulfill({ json: products })
    }
    posts++
    if (posts === 1) return route.abort()
    products = products.filter((item) => item.id !== 1)
    return route.fulfill({ json: { id: 1, excluido: true } })
  })
  await enterOwner(page)
  const dialog = await openDelete(page)
  await dialog
    .getByRole('button', { name: 'Excluir produto', exact: true })
    .click()
  await expect(dialog).toContainText('Conferindo a lista...')
  await expect(
    dialog.getByRole('button', {
      name: 'Tentar excluir novamente',
      exact: true,
    })
  ).toHaveCount(0)
  expect(posts).toBe(1)
  release()
  await expect(dialog).toContainText('produto ainda está no cardápio')
  await dialog
    .getByRole('button', { name: 'Tentar excluir novamente', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expectTotals(page, 2, 1)
  expect(posts).toBe(2)
  expect(gets).toBe(3)
})

test('resultado incerto continua bloqueado após fechar e reabrir até consultar a lista', async ({
  page,
}) => {
  const methods = []
  let gets = 0
  await page.route(`${API}/dono/cardapio**`, (route) => {
    methods.push(route.request().method())
    if (route.request().method() === 'POST') return route.abort()
    gets++
    return gets === 2 ? route.abort() : route.fulfill({ json: fixtures })
  })
  await enterOwner(page)
  await row(page)
    .getByRole('button', { name: /^Editar/ })
    .click()
  let dialog = await openDelete(page)
  await dialog
    .getByRole('button', { name: 'Excluir produto', exact: true })
    .click()
  await expect(dialog).toContainText('Não foi possível conferir a lista.')
  await expect(
    dialog.getByRole('button', {
      name: 'Tentar excluir novamente',
      exact: true,
    })
  ).toHaveCount(0)
  await dialog
    .getByRole('button', { name: 'Voltar aos produtos', exact: true })
    .click()
  await expect(
    row(page).getByRole('button', { name: /^Editar/ })
  ).toBeDisabled()
  await expect(
    row(page).getByRole('button', { name: /^Pausar/ })
  ).toBeDisabled()
  await expect(page.getByLabel('Nome', { exact: true })).toBeDisabled()
  await row(page)
    .getByRole('button', { name: /^Conferir exclusão/ })
    .click()
  dialog = page.getByRole('dialog', { name: 'Excluir produto', exact: true })
  await expect(
    dialog.getByRole('button', { name: 'Excluir produto', exact: true })
  ).toHaveCount(0)
  await dialog
    .getByRole('button', { name: 'Conferir lista', exact: true })
    .click()
  await expect(
    dialog.getByRole('button', {
      name: 'Tentar excluir novamente',
      exact: true,
    })
  ).toBeEnabled()
  await expect(page.getByLabel('Nome', { exact: true })).toBeEnabled()
  expect(methods).toEqual(['GET', 'POST', 'GET', 'GET'])
})

test('erro HTTP não remove o produto e mantém a orientação do servidor após conferir a lista', async ({
  page,
}) => {
  await page.route(`${API}/dono/cardapio**`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: fixtures })
      : route.fulfill({
          status: 500,
          json: { detail: 'Não foi possível excluir agora.' },
        })
  )
  await enterOwner(page)
  const dialog = await openDelete(page)
  await dialog
    .getByRole('button', { name: 'Excluir produto', exact: true })
    .click()
  await expect(dialog).toContainText('Não foi possível excluir agora.')
  await expect(
    dialog.getByRole('button', {
      name: 'Tentar excluir novamente',
      exact: true,
    })
  ).toBeEnabled()
  await expectTotals(page, 3, 2)
})

test('exclusão confirmada atualiza os totais mesmo se a atualização da lista falhar', async ({
  page,
}) => {
  let gets = 0
  await page.route(`${API}/dono/cardapio**`, (route) => {
    if (route.request().method() === 'POST')
      return route.fulfill({ json: { id: 1, excluido: true } })
    gets++
    if (gets === 2) return route.abort()
    return route.fulfill({ json: gets === 1 ? fixtures : fixtures.slice(1) })
  })
  await enterOwner(page)
  const dialog = await openDelete(page)
  await dialog
    .getByRole('button', { name: 'Excluir produto', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText(
    'Não foi possível carregar os produtos.'
  )
  await expectTotals(page, 2, 1)
  await page
    .getByRole('button', { name: 'Tentar carregar novamente', exact: true })
    .click()
  await expect(row(page)).toHaveCount(0)
  await expect(row(page, fixtures[1].nome)).toBeVisible()
  await expectTotals(page, 2, 1)
})
