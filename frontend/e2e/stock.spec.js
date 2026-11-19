import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const client = '22222222-2222-4222-8222-222222222222'
const configuration = {
  public_key: 'TEST-public-only',
  apple_pay: { enabled: false },
  google_pay: { enabled: false },
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (uuid) => localStorage.setItem('uuid_cliente', uuid),
    client
  )
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
})

test('cardápio mostra últimas unidades e bloqueia apenas adicionar um item esgotado', async ({
  page,
}) => {
  const items = [
    {
      id: 1,
      nome: 'Água',
      preco: '2.50',
      tipo: 'Bebidas',
      estoque_baixo: true,
      esgotado: false,
    },
    {
      id: 2,
      nome: 'Suco',
      preco: '5.00',
      tipo: 'Bebidas',
      estoque_baixo: false,
      esgotado: true,
    },
  ]
  await page.route(`${API}/cardapio`, (route) => route.fulfill({ json: items }))
  await page.route(`${API}/clientes/${client}/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.goto('/')
  const water = page.locator('article.product-card').filter({ hasText: 'Água' })
  const juice = page.locator('article.product-card').filter({ hasText: 'Suco' })
  await expect(water).toContainText('Últimas unidades!')
  await expect(juice).toContainText('Esgotado')
  await expect(
    juice.getByRole('button', { name: 'Adicionar uma unidade de Suco' })
  ).toBeDisabled()
  await water
    .getByRole('button', { name: 'Adicionar uma unidade de Água' })
    .click()
  await expect(
    water.getByRole('button', { name: 'Remover uma unidade de Água' })
  ).toBeEnabled()
  await juice.getByRole('button', { name: 'Ver detalhes de Suco' }).click()
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Esgotado', exact: true })
  ).toBeDisabled()
})

async function seedOwner(page) {
  const products = [
    {
      id: 1,
      nome: 'Água',
      tipo: 'Bebidas',
      disponivel: true,
      quantidade: 10,
      reservado: 2,
      livre: 8,
      versao: 0,
      componentes: [],
    },
    {
      id: 2,
      nome: 'Combo água',
      tipo: 'Combos',
      disponivel: true,
      quantidade: null,
      reservado: 0,
      livre: null,
      versao: 0,
      componentes: [],
    },
  ]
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
  await page.route(`${API}/dono/estoque`, (route) => {
    expect(route.request().headers().authorization).toBe(
      `Bearer ${OWNER_TEST_TOKEN}`
    )
    return route.fulfill({ json: products })
  })
  await page.route(`${API}/dono/estoque/movimentos`, (route) =>
    route.fulfill({ json: { registros: [], proximo_cursor: null } })
  )
  await page.route(`${API}/dono/estoque/pendencias`, (route) =>
    route.fulfill({ json: [] })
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
  return products
}

test('dono conta estoque e configura componentes do combo com versão', async ({
  page,
}, testInfo) => {
  const products = await seedOwner(page)
  const writes = []
  await page.route(`${API}/dono/estoque/1/quantidade`, async (route) => {
    writes.push(route.request().postDataJSON())
    products[0] = { ...products[0], quantidade: 20, livre: 18, versao: 1 }
    await route.fulfill({ json: { ok: true } })
  })
  await page.getByText('Contar ou repor estoque', { exact: true }).click()
  await page.getByLabel('Contagem atual (inclui reservado)').fill('20')
  await page.getByLabel('Motivo da contagem').fill('Reposição da festa')
  await page.getByRole('button', { name: 'Salvar contagem' }).click()
  await expect(
    page.getByText('Alteração confirmada. Saldos atualizados.')
  ).toBeVisible()
  expect(writes).toEqual([
    { quantidade: 20, versao: 0, motivo: 'Reposição da festa' },
  ])
  await expect(page.locator('.stock-product').first()).toContainText('18')
  let recipe
  await page.route(`${API}/dono/estoque/2/composicao`, async (route) => {
    recipe = route.request().postDataJSON()
    products[1] = {
      ...products[1],
      componentes: recipe.componentes,
      livre: 9,
      versao: 1,
    }
    await route.fulfill({ json: { ok: true } })
  })
  await page.getByText('Configurar composição', { exact: true }).click()
  await page.getByLabel('Produto', { exact: true }).selectOption('1')
  await page.getByLabel('Unidades por combo').fill('2')
  await page.getByRole('button', { name: 'Salvar composição' }).click()
  await expect(page.locator('.stock-product').nth(1)).toContainText('9')
  expect(recipe).toEqual({
    versao: 0,
    componentes: [{ item_id: 1, quantidade: 2 }],
  })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(
    page.getByRole('link', { name: 'Pular para o conteúdo', exact: true })
  ).not.toBeInViewport()
  await page.screenshot({
    path: `docs/capturas/dono-estoque-${testInfo.project.name}.png`,
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
  })
  await page.setViewportSize({ width: 320, height: 760 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.screenshot({ path: '/tmp/supbar-stock-owner.png', fullPage: true })
})

test('contagem concorrente rejeitada atualiza saldos sem repetir a alteração', async ({
  page,
}) => {
  const products = await seedOwner(page)
  let writes = 0
  await page.route(`${API}/dono/estoque/1/quantidade`, async (route) => {
    writes += 1
    products[0] = { ...products[0], quantidade: 7, livre: 5, versao: 1 }
    await route.fulfill({
      status: 409,
      json: {
        detail:
          'O estoque mudou. Atualize os saldos antes de salvar novamente.',
      },
    })
  })
  await page.getByText('Contar ou repor estoque', { exact: true }).click()
  await page.getByLabel('Contagem atual (inclui reservado)').fill('20')
  await page.getByLabel('Motivo da contagem').fill('Contagem manual')
  await page.getByRole('button', { name: 'Salvar contagem' }).click()
  await expect(
    page.getByText(
      'O estoque mudou. Atualize os saldos antes de salvar novamente.'
    )
  ).toBeVisible()
  await expect(page.locator('.stock-product').first()).toContainText('7')
  expect(writes).toBe(1)
})

test('Pix conta seis minutos e oculta o código até confirmar cancelamento', async ({
  page,
}) => {
  const now = new Date('2026-11-19T00:00:00Z')
  await page.clock.install({ time: now })
  let state = {
    pedido_id: 71,
    total: '2.50',
    status: 'pendente',
    metodo: 'pix',
    tentativa_id: '00000000-0000-4000-8000-000000000001',
    qr_code: 'PIX-UNIT-ONLY',
    pix_limite_em: new Date(now.getTime() + 360000).toISOString(),
    servidor_agora: now.toISOString(),
    itens: [],
  }
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({ json: configuration })
  )
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({ json: state })
  )
  await page.goto('/checkout/71')
  await expect(page.getByLabel('Tempo restante para pagar')).toContainText(
    '06:00'
  )
  await expect(
    page.getByRole('button', { name: 'Copiar código Pix', exact: true })
  ).toBeVisible()
  await page.clock.fastForward(361000)
  await expect(
    page.getByRole('heading', { name: 'Prazo do Pix encerrado.' })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Copiar código Pix', exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByRole('img', { name: 'QR Code de pagamento Pix' })
  ).toHaveCount(0)
  await expect(
    page.getByText(/Não efetue o pagamento deste código/)
  ).toBeVisible()
  state = {
    ...state,
    status: 'recusado',
    qr_code: null,
    servidor_agora: new Date(now.getTime() + 361000).toISOString(),
  }
  await page
    .getByRole('button', { name: 'Consultar pagamento', exact: true })
    .click()
  await expect(
    page.getByText(/O prazo do Pix terminou e o pagamento foi encerrado/)
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: '1. Seus dados' })
  ).toBeVisible()
})

test('reabrir checkout mantém o prazo do servidor sem reiniciar seis minutos', async ({
  page,
}) => {
  await page.route(`${API}/pagamentos/config`, (route) =>
    route.fulfill({ json: configuration })
  )
  await page.route(`${API}/pedido/71/pagamento/status`, (route) =>
    route.fulfill({
      json: {
        pedido_id: 71,
        total: '2.50',
        status: 'pendente',
        metodo: 'pix',
        qr_code: 'PIX-UNIT-ONLY',
        pix_limite_em: '2026-11-19T00:06:00Z',
        servidor_agora: '2026-11-19T00:03:00Z',
        itens: [],
      },
    })
  )
  await page.goto('/checkout/71')
  await expect(page.getByLabel('Tempo restante para pagar')).toContainText(
    '03:00'
  )
  await page.reload()
  await expect(page.getByLabel('Tempo restante para pagar')).toContainText(
    '03:00'
  )
})
