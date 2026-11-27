import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const now = '2026-11-28T02:00:00Z'
const active = {
  id: '11111111-1111-4111-8111-111111111111',
  nome: 'Festa de sábado',
  inicio_em: '2026-11-27T22:00:00Z',
  fim_em: null,
  estado: 'em_andamento',
  versao: 0,
}

function indicators(festa, empty = false) {
  const start = new Date(festa.inicio_em).getTime()
  const hidden = ['agendada', 'cancelada'].includes(festa.estado)
  return {
    festa,
    servidor_agora: hidden ? now : new Date(start + 4 * 3600000).toISOString(),
    resumo: hidden
      ? null
      : {
          vendas_brutas: empty ? '0.00' : '684.50',
          pedidos_pagos: empty ? 0 : 37,
          ticket_medio: empty ? '0.00' : '18.50',
          unidades_vendidas: empty ? 0 : 82,
          pedidos_retirados: empty ? 0 : 30,
          aguardando_retirada: empty ? 0 : 7,
        },
    produtos: empty || hidden
      ? []
      : [
          { id: 1, nome: 'Água mineral', quantidade: 46, total: '230.00' },
          { id: 2, nome: 'Combo de lanches', quantidade: 22, total: '330.00' },
          { id: 3, nome: 'Suco de laranja', quantidade: 14, total: '124.50' },
        ],
    pagamentos: empty || hidden
      ? []
      : [
          { metodo: 'pix', pedidos: 28, total: '518.00' },
          { metodo: 'cartao', pedidos: 9, total: '166.50' },
        ],
    por_horario: (hidden ? [] : [90, 187.5, 240, 167]).map((total, i) => ({
      inicio_em: new Date(start + i * 3600000).toISOString(),
      fim_em: new Date(start + (i + 1) * 3600000).toISOString(),
      total: String(total),
      pedidos: [5, 10, 13, 9][i],
    })),
  }
}

async function setup(page, initial = []) {
  const state = {
    festas: structuredClone(initial),
    writes: [],
    reads: 0,
    failReport: false,
    unauthorized: false,
    empty: false,
  }
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/dono/sessoes`, (route) =>
    route.fulfill({ json: ownerSessionResponse })
  )
  await page.route(`${API}/dono/verificar`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes/sair`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/dono/festas**`, async (route) => {
    const req = route.request()
    expect(req.headers().authorization).toBe(`Bearer ${OWNER_TEST_TOKEN}`)
    expect(req.headers()['x-api-key']).toBeUndefined()
    if (state.unauthorized)
      return route.fulfill({
        status: 401,
        json: { detail: 'Sessão expirada.' },
      })
    const url = new URL(req.url())
    const parts = url.pathname.split('/').filter(Boolean)
    if (req.method() === 'GET' && parts.length === 2) {
      state.reads++
      const pageNumber = Number(url.searchParams.get('pagina'))
      return route.fulfill({
        json: {
          festas: state.festas.slice((pageNumber - 1) * 20, pageNumber * 20),
          aberta:
            state.festas.find((f) =>
              ['agendada', 'em_andamento'].includes(f.estado)
            ) || null,
          pagina: pageNumber,
          total: state.festas.length,
          tem_proxima: pageNumber * 20 < state.festas.length,
          servidor_agora: now,
        },
      })
    }
    const festa = state.festas.find((f) => f.id === parts[2])
    if (req.method() === 'GET') {
      if (state.failReport) return route.abort('internetdisconnected')
      return festa
        ? route.fulfill({ json: indicators(festa, state.empty) })
        : route.fulfill({
            status: 404,
            json: { detail: 'Festa não encontrada.' },
          })
    }
    const body = req.postData() ? req.postDataJSON() : null
    state.writes.push({ path: url.pathname, body })
    if (parts.length === 2) {
      const created = {
        ...active,
        id: body.id,
        nome: body.nome,
        inicio_em: body.inicio_em || now,
        estado:
          body.inicio_em && new Date(body.inicio_em) > new Date(now)
            ? 'agendada'
            : 'em_andamento',
      }
      state.festas.unshift(created)
      return route.fulfill({ status: 201, json: created })
    }
    if (parts[3] === 'editar')
      Object.assign(festa, body, { versao: festa.versao + 1 })
    if (parts[3] === 'encerrar') {
      expect(req.postData()).toBeNull()
      Object.assign(festa, {
        estado: 'encerrada',
        fim_em: now,
        versao: festa.versao + 1,
      })
    }
    if (parts[3] === 'cancelar') {
      expect(req.postData()).toBeNull()
      Object.assign(festa, { estado: 'cancelada', versao: festa.versao + 1 })
    }
    return route.fulfill({ json: festa })
  })
  return state
}

async function login(page) {
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-test-only')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Vendas da festa.' })
  ).toBeVisible()
}

async function capture(page, testInfo, name) {
  if (!['desktop', 'mobile'].includes(testInfo.project.name)) return
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(
    page.getByRole('link', { name: 'Pular para o conteúdo', exact: true })
  ).not.toBeInViewport()
  await page.screenshot({
    path: `docs/capturas/dashboard-${name}-${testInfo.project.name}.png`,
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
  })
}

test('dashboard só consulta dados após login e permite cancelar a criação', async ({
  page,
}, testInfo) => {
  const state = await setup(page)
  await page.goto('/dono')
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  expect(state.reads).toBe(0)
  await login(page)
  await expect(page.getByText('Cada festa, sua história.')).toBeVisible()
  await capture(page, testInfo, 'vazio')
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Nova festa', exact: true })
  await dialog.getByLabel('Nome da festa').fill('Não salvar')
  await dialog.getByRole('button', { name: 'Voltar', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(state.writes).toHaveLength(0)
})

test('inicia festa, mostra totais, gráfico acessível e controles confortáveis', async ({
  page,
}, testInfo) => {
  const state = await setup(page)
  await login(page)
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  await page.getByLabel('Nome da festa').fill(active.nome)
  await page.getByRole('button', { name: 'Iniciar festa', exact: true }).click()
  await expect(page.locator('.dash-revenue')).toContainText('684,50')
  expect(state.writes[0].body).toMatchObject({
    nome: active.nome,
    inicio_em: null,
  })
  expect(state.writes[0].body.id).toMatch(/^[a-f0-9-]{36}$/)
  await expect(
    page.locator('.dash-metric').filter({ hasText: 'Pedidos pagos' })
  ).toContainText('37')
  await expect(page.locator('.dash-pickups')).toContainText(
    '7 pedidos pagos aguardando retirada'
  )
  await expect(
    page.getByRole('img', {
      name: 'Evolução das vendas confirmadas ao longo da festa',
    })
  ).toBeVisible()
  await page.getByText('Ver vendas por horário', { exact: true }).click()
  await expect(page.getByRole('table').first()).toContainText('187,50')
  await page.getByText('Ver vendas por horário', { exact: true }).click()
  await capture(page, testInfo, 'ativo')
  await page.setViewportSize({ width: 320, height: 760 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  for (const button of await page
    .locator('.owner-dashboard button:visible')
    .all())
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(48)
})

test('agenda no fuso local, edita e cancela sem liberar indicadores antes do início', async ({
  page,
}, testInfo) => {
  const state = await setup(page)
  await login(page)
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  await page.getByLabel('Nome da festa').fill('Festa de dezembro')
  await page.getByRole('button', { name: 'Escolher data', exact: true }).click()
  await page.getByLabel('Data e hora de início').fill('2026-12-12T20:00')
  const expectedDate = await page.evaluate(() =>
    new Date('2026-12-12T20:00').toISOString()
  )
  await page
    .getByRole('button', { name: 'Salvar período', exact: true })
    .click()
  await expect(page.getByText('Tudo pronto para começar.')).toBeVisible()
  await expect(page.locator('.dash-metrics')).toHaveCount(0)
  expect(state.writes[0].body.inicio_em).toBe(expectedDate)
  await capture(page, testInfo, 'agendado')
  await page
    .getByRole('button', { name: 'Editar agendamento', exact: true })
    .click()
  const edit = page.getByRole('dialog')
  await expect(edit.getByLabel('Data e hora de início')).toHaveValue(
    '2026-12-12T20:00'
  )
  await edit.getByLabel('Nome da festa').fill('Festa de dezembro editada')
  await edit
    .getByRole('button', { name: 'Salvar agendamento', exact: true })
    .click()
  await expect(page.locator('.dash-period')).toContainText(
    'Festa de dezembro editada'
  )
  expect(state.writes[1].body.versao).toBe(0)
  await page
    .getByRole('button', { name: 'Cancelar agendamento', exact: true })
    .click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirmar cancelamento' })
    .click()
  await expect(
    page.getByText('Agendamento cancelado.', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Nova festa', exact: true })
  ).toBeEnabled()
  await expect(page.locator('.dash-metrics')).toHaveCount(0)
})

test('libera indicadores automaticamente quando o servidor informa festa iniciada', async ({
  page,
}) => {
  const state = await setup(page, [
    { ...active, estado: 'agendada', inicio_em: '2026-12-12T23:00:00Z' },
  ])
  await page.clock.install()
  await login(page)
  await expect(page.getByText('Tudo pronto para começar.')).toBeVisible()
  await expect(page.locator('.dash-metrics')).toHaveCount(0)
  state.festas[0].estado = 'em_andamento'
  await page.clock.fastForward(15000)
  await expect(page.locator('.dash-revenue')).toContainText('684,50')
  await expect(
    page.getByRole('button', { name: 'Encerrar festa', exact: true })
  ).toBeVisible()
})

test('confirma encerramento, preserva histórico e começa outra contagem', async ({
  page,
}, testInfo) => {
  const state = await setup(page, [active])
  await login(page)
  await page
    .getByRole('button', { name: 'Encerrar festa', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toContainText(active.nome)
  await expect(page.getByRole('dialog')).toContainText(
    'Pagamentos confirmados depois do encerramento não entram neste período.'
  )
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Voltar', exact: true })
    .click()
  expect(state.writes).toHaveLength(0)
  await page
    .getByRole('button', { name: 'Encerrar festa', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Confirmar encerramento', exact: true })
    .click()
  await expect(page.locator('.dash-status')).toHaveText('Encerrada')
  await capture(page, testInfo, 'historico')
  state.empty = true
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  await page.getByLabel('Nome da festa').fill('Próxima festa')
  await page.getByRole('button', { name: 'Iniciar festa', exact: true }).click()
  await expect(page.locator('.dash-revenue')).toContainText('0,00')
  await expect(
    page.getByText('Nenhum pagamento confirmado neste período.', {
      exact: false,
    })
  ).toBeVisible()
  state.empty = false
  await page
    .locator('.dash-history')
    .getByRole('button', { name: new RegExp(active.nome) })
    .click()
  await expect(page.locator('.dash-period')).toContainText(active.nome)
  await expect(page.locator('.dash-revenue')).toContainText('684,50')
  expect(state.festas).toHaveLength(2)
})

test('confere criação com resposta perdida sem duplicar a festa', async ({
  page,
}) => {
  const state = await setup(page)
  let creations = 0
  await page.route(`${API}/dono/festas`, async (route) => {
    const body = route.request().postDataJSON()
    creations++
    state.festas.push({ ...active, id: body.id, nome: body.nome })
    await route.abort('connectionreset')
  })
  await login(page)
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  await page.getByLabel('Nome da festa').fill('Resposta perdida')
  await page.getByRole('button', { name: 'Iniciar festa', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.dash-period')).toContainText('Resposta perdida')
  expect(creations).toBe(1)
  expect(state.festas).toHaveLength(1)
})

test('tentativa incerta mantém os dados e o UUID para conferir após reconexão', async ({
  page,
}) => {
  const state = await setup(page)
  const bodies = []
  let disconnected = true
  await page.route(`${API}/dono/festas`, async (route) => {
    const body = route.request().postDataJSON()
    bodies.push(body)
    if (disconnected) return route.abort('internetdisconnected')
    state.festas.push({ ...active, id: body.id, nome: body.nome })
    return route.fulfill({ status: 201, json: state.festas[0] })
  })
  await login(page)
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  await page.getByLabel('Nome da festa').fill('Festa mantida')
  await page.getByRole('button', { name: 'Iniciar festa', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('A conexão foi interrompida.')
  await expect(dialog.getByLabel('Nome da festa')).toBeDisabled()
  disconnected = false
  await dialog
    .getByRole('button', { name: 'Conferir e tentar novamente' })
    .click()
  await expect(dialog).toHaveCount(0)
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toEqual(bodies[0])
})

test('falha ao atualizar identifica valores antigos e permite recuperar', async ({
  page,
}) => {
  const state = await setup(page, [active])
  await login(page)
  await expect(page.locator('.dash-revenue')).toContainText('684,50')
  state.failReport = true
  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await expect(
    page.getByText('Os valores abaixo são da última consulta.', {
      exact: false,
    })
  ).toBeVisible()
  await expect(page.locator('.dash-revenue')).toContainText('684,50')
  state.failReport = false
  await page
    .getByRole('button', { name: 'Atualizar painel', exact: true })
    .click()
  await expect(
    page.getByText('Não foi possível atualizar os indicadores.', {
      exact: true,
    })
  ).not.toBeVisible()
})

test('sessão expirada retorna ao login sem expor indicadores', async ({
  page,
}) => {
  const state = await setup(page, [active])
  await login(page)
  await expect(page.locator('.dash-revenue')).toBeVisible()
  state.unauthorized = true
  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  await expect(page.locator('.owner-dashboard')).toHaveCount(0)
  expect(
    await page.evaluate(() => sessionStorage.getItem('supbar.owner.session.v1'))
  ).toBeNull()
})

test('histórico pagina sem misturar o relatório de outra festa', async ({
  page,
}) => {
  await setup(
    page,
    Array.from({ length: 21 }, (_, i) => ({
      ...active,
      id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`,
      nome: `Festa anterior ${i + 1}`,
      estado: 'encerrada',
      fim_em: now,
    }))
  )
  await login(page)
  await expect(page.locator('.dash-period')).toContainText('Festa anterior 1')
  await page.getByRole('button', { name: 'Próxima', exact: true }).click()
  await expect(page.locator('.dash-period')).toContainText('Festa anterior 21')
  await expect(page.locator('.dash-history')).toContainText(
    'Página 2 · 21 festas'
  )
  await page.getByRole('button', { name: 'Anterior', exact: true }).click()
  await expect(page.locator('.dash-period')).toContainText('Festa anterior 1')
})

test('modal em 320 px mantém toque, contraste, teclado e bloqueio durante gravação', async ({
  page,
}, testInfo) => {
  const state = await setup(page)
  await login(page)
  await page.setViewportSize({ width: 320, height: 760 })
  await page.getByRole('button', { name: 'Nova festa', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nome da festa').fill('Festa acessível')
  await dialog
    .getByRole('button', { name: 'Escolher data', exact: true })
    .click()
  await dialog.getByLabel('Data e hora de início').fill('2026-12-12T20:00')
  for (const control of await dialog
    .locator('button:visible, input:visible')
    .all())
    expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(48)
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true
  )
  if (testInfo.project.name === 'desktop') {
    await dialog
      .getByRole('button', { name: 'Escolher data', exact: true })
      .hover()
    expect(
      await dialog
        .getByRole('button', { name: 'Escolher data', exact: true })
        .evaluate((el) => getComputedStyle(el).color)
    ).toBe('rgb(255, 255, 255)')
  }
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  await page.route(`${API}/dono/festas`, async (route) => {
    const body = route.request().postDataJSON()
    await pending
    const festa = { ...active, ...body, estado: 'agendada' }
    state.festas.push(festa)
    await route.fulfill({ status: 201, json: festa })
  })
  await dialog
    .getByRole('button', { name: 'Salvar período', exact: true })
    .click()
  await expect(
    dialog.getByRole('button', { name: 'Conferindo…', exact: true })
  ).toBeDisabled()
  await expect(
    dialog.getByRole('button', { name: 'Fechar', exact: true })
  ).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Sair', exact: true })
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect(dialog).toHaveCount(0)
})
