import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const registro = {
  id: 29,
  pedido_id: 63,
  total: '12.50',
  origem: 'bartender',
  bartender: { id: 1, nome: 'João Silva', login: 'joao.silva.1' },
  retirado_em: '2026-11-16T18:30:00Z',
  id_pagamento_externo: 'ORD-FICTICIA',
  pagador: {
    email: 'buyer@example.test',
    documento_tipo: 'CPF',
    documento: '*******8909',
  },
  itens: [{ nome: 'Água mineral', quantidade: 2, preco_unitario: '6.25' }],
}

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
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [] })
  )
})

async function abrir(page) {
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-unit-only')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Retiradas', exact: true }).click()
}

test('dono consulta snapshot, revela documento sob demanda e sair limpa o histórico', async ({
  page,
}, testInfo) => {
  let detalhes = 0
  await page.route(`${API}/dono/retiradas**`, (route) => {
    expect(route.request().headers().authorization).toBe(
      `Bearer ${OWNER_TEST_TOKEN}`
    )
    const caminho = new URL(route.request().url()).pathname
    if (caminho.endsWith('/29')) {
      detalhes++
      return route.fulfill({
        json: {
          ...registro,
          pagador: { ...registro.pagador, documento: '12345678909' },
        },
      })
    }
    return route.fulfill({
      json: { registros: [registro], proximo_cursor: null },
    })
  })
  await abrir(page)
  await expect(page.getByRole('heading', { name: 'Pedido #63' })).toBeVisible()
  await expect(page.getByText('João Silva', { exact: true })).toBeVisible()
  await expect(page.getByText('joao.silva.1', { exact: true })).toBeVisible()
  await expect(
    page.getByText('buyer@example.test', { exact: true })
  ).toBeVisible()
  await expect(page.getByText('*******8909', { exact: true })).toBeVisible()
  await expect(page.getByText('12345678909', { exact: true })).toHaveCount(0)
  expect(detalhes).toBe(0)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(
    page.getByRole('link', { name: 'Pular para o conteúdo', exact: true })
  ).not.toBeInViewport()
  await page.screenshot({
    path: `docs/capturas/dono-retiradas-${testInfo.project.name}.png`,
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Ver documento completo' }).click()
  await expect(page.getByText('12345678909', { exact: true })).toBeVisible()
  expect(detalhes).toBe(1)
  await page.getByRole('button', { name: 'Ocultar documento' }).click()
  await expect(page.getByText('12345678909', { exact: true })).toHaveCount(0)
  await expect(page.getByText('*******8909', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(
    page.getByText('buyer@example.test', { exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
})

test('busca por pedido e paginação usam a API e descartam a página anterior', async ({
  page,
}) => {
  const pedidos = []
  await page.route(`${API}/dono/retiradas**`, (route) => {
    const params = new URL(route.request().url()).searchParams
    pedidos.push(Object.fromEntries(params))
    const antigo = params.get('antes_de') === '29'
    const filtrado = params.get('pedido_id') === '777'
    return route.fulfill({
      json: {
        registros: filtrado
          ? []
          : [{ ...registro, ...(antigo ? { id: 28, pedido_id: 62 } : {}) }],
        proximo_cursor: !antigo && !filtrado ? 29 : null,
      },
    })
  })
  await abrir(page)
  await page.getByRole('button', { name: 'Ver retiradas anteriores' }).click()
  await expect(page.getByRole('heading', { name: 'Pedido #62' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pedido #63' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Voltar às mais recentes' }).click()
  await expect(page.getByRole('heading', { name: 'Pedido #63' })).toBeVisible()
  await page.getByLabel('Número do pedido', { exact: true }).fill('777')
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(
    page.getByText('Nenhuma retirada encontrada.', { exact: true })
  ).toBeVisible()
  expect(pedidos.some((params) => params.antes_de === '29')).toBe(true)
  expect(pedidos.at(-1).pedido_id).toBe('777')
})

test('carregamento não aparece como vazio e falha permite tentar novamente', async ({
  page,
}) => {
  let liberar
  const pendente = new Promise((resolve) => {
    liberar = resolve
  })
  let fase = 'pendente'
  await page.route(`${API}/dono/retiradas**`, async (route) => {
    if (fase !== 'pronto') {
      await pendente
      return route.fulfill({
        status: 503,
        json: { detail: 'Histórico indisponível neste momento.' },
      })
    }
    return route.fulfill({
      json: { registros: [registro], proximo_cursor: null },
    })
  })
  await abrir(page)
  await expect(
    page.getByText('Carregando histórico…', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('Nenhuma retirada encontrada.', { exact: true })
  ).toHaveCount(0)
  liberar()
  await expect(page.getByRole('alert')).toContainText(
    'Histórico indisponível neste momento.'
  )
  fase = 'pronto'
  await page
    .getByRole('button', { name: 'Tentar novamente', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Pedido #63' })).toBeVisible()
})

test('pagamento antigo e chave compartilhada aparecem sem inventar dados', async ({
  page,
}) => {
  await page.route(`${API}/dono/retiradas**`, (route) =>
    route.fulfill({
      json: {
        registros: [
          {
            ...registro,
            bartender: null,
            origem: 'chave_bar',
            pagador: { email: null, documento_tipo: null, documento: null },
          },
        ],
        proximo_cursor: null,
      },
    })
  )
  await abrir(page)
  await expect(
    page.getByText(
      'Chave compartilhada do bar — sem identificação individual',
      { exact: true }
    )
  ).toBeVisible()
  await expect(
    page.getByText('Não registrado neste pagamento', { exact: true })
  ).toHaveCount(2)
  await expect(
    page.getByRole('button', { name: 'Ver documento completo' })
  ).toHaveCount(0)
})
