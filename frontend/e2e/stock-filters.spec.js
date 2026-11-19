import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const kinds = [
  'contagem_dono',
  'composicao_dono',
  'reserva',
  'liberacao',
  'venda',
]
const normalize = (value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

async function setup(page) {
  const products = [
    {
      id: 1,
      nome: 'Água',
      tipo: 'Bebidas',
      quantidade: 30,
      reservado: 0,
      livre: 30,
    },
    {
      id: 2,
      nome: 'Energético',
      tipo: 'Bebidas',
      quantidade: 12,
      reservado: 0,
      livre: 12,
    },
    {
      id: 3,
      nome: 'Vodka',
      tipo: 'Bebidas',
      quantidade: 10,
      reservado: 0,
      livre: 10,
    },
    {
      id: 4,
      nome: 'Combo água',
      tipo: 'Combos',
      quantidade: null,
      reservado: 0,
      livre: null,
    },
  ].map((item) => ({ ...item, disponivel: true, versao: 0, componentes: [] }))
  const rows = Array.from({ length: 38 }, (_, index) => ({
    id: 50 - index,
    produto: index >= 35 ? 'Vodka' : 'Água',
    motivo: index >= 35 ? 'reserva' : kinds[Math.min(index, 4)],
    pedido_id: 100 + index,
    saldo_delta: 0,
    reserva_delta: 1,
    saldo_apos: 30,
    reservado_apos: 1,
    observacao: null,
    criado_em: '2026-11-19T00:00:00Z',
  }))
  const queries = []
  const control = { fail: false, delayVodka: false }
  await page.route(`${API}/**`, (route) =>
    route.fulfill({ status: 501, json: { detail: 'Rota não prevista' } })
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
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/dono/estoque`, (route) =>
    route.fulfill({ json: products })
  )
  await page.route(`${API}/dono/estoque/pendencias`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(
    (url) => url.origin === API && url.pathname === '/dono/estoque/movimentos',
    async (route) => {
      const params = new URL(route.request().url()).searchParams
      queries.push(Object.fromEntries(params))
      expect(route.request().headers().authorization).toBe(
        `Bearer ${OWNER_TEST_TOKEN}`
      )
      if (control.fail)
        return route.fulfill({
          status: 503,
          json: { detail: 'Histórico indisponível no momento.' },
        })
      if (control.delayVodka && params.get('produto') === 'Vodka')
        await new Promise((resolve) => setTimeout(resolve, 400))
      const filtered = rows.filter(
        (row) =>
          (!params.get('produto') ||
            normalize(row.produto).includes(
              normalize(params.get('produto'))
            )) &&
          (!params.get('tipo') || row.motivo === params.get('tipo')) &&
          (!params.get('antes_de') || row.id < Number(params.get('antes_de')))
      )
      await route
        .fulfill({
          json: {
            registros: filtered.slice(0, 20),
            proximo_cursor: filtered.length > 20 ? filtered[19].id : null,
          },
        })
        .catch(() => {})
    }
  )
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-test-only')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Estoque', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Água', exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByRole('list', { name: 'Histórico de movimentações' })
      .getByRole('listitem')
  ).toHaveCount(20)
  return { products, rows, queries, control }
}

test('busca de estoque ignora acentos, limpa e preserva opções dos componentes', async ({
  page,
}) => {
  await setup(page)
  const search = page.getByLabel('Pesquisar no estoque', { exact: true })
  await search.fill('AGUA')
  await expect(page.locator('.stock-product')).toHaveCount(2)
  await expect(
    page.getByRole('status').filter({ hasText: '2 de 4 produtos' })
  ).toBeVisible()
  await search.fill('energetico')
  await expect(page.locator('.stock-product')).toHaveCount(1)
  await expect(page.locator('.stock-product')).toContainText('Energético')
  await search.fill('não existe')
  await expect(
    page.getByText('Nenhum produto encontrado. Tente outro nome.')
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Limpar pesquisa', exact: true })
    .click()
  await expect(page.locator('.stock-product')).toHaveCount(4)
  await search.fill('combo')
  await page.getByText('Configurar composição', { exact: true }).click()
  await expect(
    page.getByLabel('Produto', { exact: true }).locator('option')
  ).toHaveCount(4)
  await expect(
    page
      .getByLabel('Produto', { exact: true })
      .locator('option')
      .filter({ hasText: 'Água' })
  ).toHaveCount(1)
})

test('movimentações usam cinco etiquetas coloridas e filtros consultam registros antigos', async ({
  page,
}, testInfo) => {
  const { queries } = await setup(page)
  const history = page.getByRole('region', {
    name: 'Movimentações',
    exact: true,
  })
  const colors = await history
    .locator('.stock-movement-kind')
    .evaluateAll((elements) => {
      const result = {}
      for (const element of elements) {
        result[element.dataset.kind] = getComputedStyle(element).backgroundColor
        const square = element.querySelector('.stock-movement-square')
        if (
          !square ||
          getComputedStyle(square).backgroundColor === 'rgba(0, 0, 0, 0)'
        )
          throw new Error('Bloco sem cor')
      }
      return result
    })
  expect(Object.keys(colors).sort()).toEqual([...kinds].sort())
  expect(new Set(Object.values(colors)).size).toBe(5)
  await page.getByLabel('Produto nas movimentações').fill('Vodka')
  await page.getByLabel('Tipo de movimentação').selectOption('reserva')
  await page
    .getByRole('button', { name: 'Filtrar movimentações', exact: true })
    .click()
  await expect(history.getByRole('listitem')).toHaveCount(3)
  await expect(history.getByRole('listitem').first()).toContainText('Vodka')
  expect(queries.at(-1)).toEqual({ produto: 'Vodka', tipo: 'reserva' })
  await page
    .getByRole('button', { name: 'Limpar filtros', exact: true })
    .click()
  await expect(history.getByRole('listitem')).toHaveCount(20)
  expect(queries.at(-1)).toEqual({})
  await page.setViewportSize({ width: 320, height: 760 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await history.evaluate((element) =>
    element.scrollIntoView({ block: 'start', behavior: 'instant' })
  )
  await page.screenshot({
    path: `/tmp/supbar-stock-filters-${testInfo.project.name}.png`,
  })
})

test('paginação e atualização de saldos preservam os filtros aplicados', async ({
  page,
}) => {
  const { queries } = await setup(page)
  const history = page.getByRole('region', {
    name: 'Movimentações',
    exact: true,
  })
  await page.getByLabel('Produto nas movimentações').fill('agua')
  await page.getByLabel('Tipo de movimentação').selectOption('venda')
  await page
    .getByRole('button', { name: 'Filtrar movimentações', exact: true })
    .click()
  await expect(history.getByRole('listitem')).toHaveCount(20)
  await page
    .getByRole('button', { name: 'Ver movimentações anteriores', exact: true })
    .click()
  await expect(history.getByRole('listitem')).toHaveCount(31)
  expect(queries.at(-1)).toMatchObject({ produto: 'agua', tipo: 'venda' })
  expect(queries.at(-1)).toHaveProperty('antes_de')
  await page
    .getByRole('button', { name: 'Atualizar saldos', exact: true })
    .click()
  await expect(history.getByRole('listitem')).toHaveCount(20)
  expect(queries.at(-1)).toEqual({ produto: 'agua', tipo: 'venda' })
  await expect(page.getByLabel('Tipo de movimentação')).toHaveValue('venda')
  await expect(page.getByLabel('Produto nas movimentações')).toHaveValue('agua')
})

test('falha do histórico permite tentar de novo e não bloqueia a consulta do estoque', async ({
  page,
}) => {
  const { control } = await setup(page)
  control.fail = true
  await page.getByLabel('Produto nas movimentações').fill('Vodka')
  await page
    .getByRole('button', { name: 'Filtrar movimentações', exact: true })
    .click()
  await expect(
    page.getByText('Histórico indisponível no momento.')
  ).toBeVisible()
  await expect(
    page.getByText('Nenhuma movimentação encontrada para esses filtros.')
  ).toHaveCount(0)
  await page.getByLabel('Pesquisar no estoque', { exact: true }).fill('AGUA')
  await expect(page.locator('.stock-product')).toHaveCount(2)
  control.fail = false
  await page
    .getByRole('button', { name: 'Tentar novamente', exact: true })
    .click()
  await expect(
    page.getByRole('region', { name: 'Movimentações' }).getByRole('listitem')
  ).toHaveCount(3)
})

test('resposta antiga não substitui um filtro aplicado mais recentemente', async ({
  page,
}) => {
  const { control } = await setup(page)
  control.delayVodka = true
  await page.getByLabel('Produto nas movimentações').fill('Vodka')
  const oldRequest = page.waitForRequest((request) =>
    request.url().includes('/movimentos?produto=Vodka')
  )
  await page
    .getByRole('button', { name: 'Filtrar movimentações', exact: true })
    .click()
  await oldRequest
  await page.getByLabel('Produto nas movimentações').fill('agua')
  await page
    .getByRole('button', { name: 'Filtrar movimentações', exact: true })
    .click()
  const history = page.getByRole('region', { name: 'Movimentações' })
  await expect(history.getByRole('listitem')).toHaveCount(20)
  await expect(
    history.getByRole('listitem').filter({ hasText: 'Vodka' })
  ).toHaveCount(0)
  await expect(history.getByRole('listitem').first()).toContainText('Água')
})
