import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const OWNER_KEY = 'supbar.owner.session.v1'
const STAFF_KEY = 'supbar.bartender.session.v1'
const staffToken = 'opaque-staff-test-session'
const account = {
  id: 1,
  nome: 'João',
  sobrenome: 'Silva',
  login: 'joao.silva.1',
  ativo: true,
}

async function setup(context) {
  // Esta suíte verifica autenticação; a câmera física tem seus próprios testes.
  await context.route('**/*react-qr-scanner*.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'export function Scanner() { return null }',
    })
  )
  const state = {
    owner: true,
    staff: true,
    failure: null,
    ownerLogins: 0,
    staffLogins: 0,
    revoked: [],
  }
  await context.route(`${API}/**`, async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname
    const auth = request.headers().authorization
    if (['/dono/verificar', '/bartenders/me'].includes(path) && state.failure) {
      if (state.failure === 'offline') return route.abort('failed')
      return route.fulfill({
        status: 503,
        json: { detail: 'Servidor temporariamente indisponível.' },
      })
    }
    if (path === '/dono/sessoes') {
      expect(request.method()).toBe('POST')
      expect(request.headers()['x-api-key']).toBe('owner-key-for-login')
      state.ownerLogins++
      state.owner = true
      return route.fulfill({ json: ownerSessionResponse })
    }
    if (path === '/bartenders/login') {
      expect(request.postDataJSON()).toEqual({
        login: account.login,
        senha: 'Ex7!mP2a',
      })
      state.staffLogins++
      state.staff = true
      return route.fulfill({
        json: {
          access_token: staffToken,
          token_type: 'bearer',
          expires_in: 28800,
          bartender: account,
        },
      })
    }
    if (path.startsWith('/dono/')) {
      expect(auth).toBe(`Bearer ${OWNER_TEST_TOKEN}`)
      expect(request.headers()['x-api-key']).toBeUndefined()
      if (!state.owner)
        return route.fulfill({
          status: 401,
          json: { detail: 'Sessão encerrada.' },
        })
      if (path === '/dono/sessoes/sair') {
        state.owner = false
        state.revoked.push('owner')
      }
      return route.fulfill({
        json:
          path === '/dono/verificar' || path === '/dono/sessoes/sair'
            ? { ok: true }
            : [],
      })
    }
    if (path === '/bartenders/me' || path === '/bartenders/logout') {
      expect(auth).toBe(`Bearer ${staffToken}`)
      if (!state.staff)
        return route.fulfill({
          status: 401,
          json: { detail: 'Sessão encerrada.' },
        })
      if (path === '/bartenders/logout') {
        state.staff = false
        state.revoked.push('staff')
      }
      return route.fulfill({
        json: path === '/bartenders/me' ? account : { ok: true },
      })
    }
    if (path === '/cardapio')
      return route.fulfill({
        json: [{ id: 1, nome: 'Água', tipo: 'Bebidas', preco: '2.50' }],
      })
    if (path === '/clientes')
      return route.fulfill({
        json: { uuid: '22222222-2222-4222-8222-222222222222' },
      })
    if (/\/clientes\/[^/]+\/pedidos$/.test(path))
      return route.fulfill({ json: [] })
    if (path === '/pedido') {
      expect(auth).toBeUndefined()
      return route.fulfill({ json: { pedido_id: 90, total: '2.50' } })
    }
    if (path === '/pedido/90/pagamento') {
      expect(auth).toBeUndefined()
      return route.fulfill({
        json: { pedido_id: 90, status: 'pendente', metodo: 'pix' },
      })
    }
    return route.fulfill({ status: 501, json: { detail: 'Rota não prevista' } })
  })
  return state
}

async function ownerLogin(page) {
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-key-for-login')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
}
async function staffLogin(page) {
  await page.goto('/bartender/login')
  await page
    .getByLabel('Identificador de login', { exact: true })
    .fill(account.login)
  await page.getByLabel('Senha', { exact: true }).fill('Ex7!mP2a')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Retirada de pedidos', exact: true })
  ).toBeVisible()
}

test('dono retoma após recarregar, visitar cardápio e abrir outra aba sem salvar a chave', async ({
  page,
  context,
}) => {
  const state = await setup(context)
  await ownerLogin(page)
  const initial = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)),
    OWNER_KEY
  )
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
  await page.goto('/')
  await page.goto('/dono')
  await expect(page.getByLabel('Chave de acesso', { exact: true })).toHaveCount(
    0
  )
  const other = await context.newPage()
  await other.goto('/dono')
  await expect(
    other.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
  const saved = await other.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)),
    OWNER_KEY
  )
  expect(saved).toEqual(initial)
  expect(Object.keys(saved).sort()).toEqual(['access_token', 'expires_at'])
  expect(
    await other.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage })
    )
  ).not.toContain('owner-key-for-login')
  expect(state.ownerLogins).toBe(1)
})

test('bartender reabre o site em nova aba e mantém o prazo original sem guardar senha', async ({
  page,
  context,
}) => {
  const state = await setup(context)
  await staffLogin(page)
  const saved = await page.evaluate(
    (key) => localStorage.getItem(key),
    STAFF_KEY
  )
  await page.goto('/')
  await page.goto('/bartender/bar')
  await expect(page.getByText(account.login, { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText(account.login, { exact: true })).toBeVisible()
  const other = await context.newPage()
  await other.goto('/bartender/bar')
  await expect(other.getByText(account.login, { exact: true })).toBeVisible()
  expect(
    await other.evaluate((key) => localStorage.getItem(key), STAFF_KEY)
  ).toBe(saved)
  expect(
    await other.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage })
    )
  ).not.toContain('Ex7!mP2a')
  expect(state.staffLogins).toBe(1)
})

for (const failure of ['offline', '503']) {
  test(`falha ${failure} preserva os dois acessos e permite recuperar sem digitar credenciais`, async ({
    page,
    context,
  }) => {
    const state = await setup(context)
    await ownerLogin(page)
    const staff = await context.newPage()
    await staffLogin(staff)
    state.failure = failure
    await page.reload()
    await staff.reload()
    await expect(
      page.getByText('Seu acesso está guardado neste navegador.', {
        exact: true,
      })
    ).toBeVisible()
    await expect(
      staff.getByText('Sua sessão está guardada neste navegador.', {
        exact: true,
      })
    ).toBeVisible()
    await expect(
      page.getByLabel('Chave de acesso', { exact: true })
    ).toHaveCount(0)
    await expect(staff.getByLabel('Senha', { exact: true })).toHaveCount(0)
    state.failure = null
    await page.getByRole('button', { name: 'Tentar recuperar acesso' }).click()
    await staff.getByRole('button', { name: 'Tentar recuperar sessão' }).click()
    await expect(
      page.getByRole('heading', { name: 'Área do dono', exact: true })
    ).toBeVisible()
    await expect(staff.getByText(account.login, { exact: true })).toBeVisible()
    expect(state.ownerLogins).toBe(1)
    expect(state.staffLogins).toBe(1)
  })
}

test('logout sincroniza abas do mesmo papel e preserva o outro papel', async ({
  page,
  context,
}) => {
  const state = await setup(context)
  await ownerLogin(page)
  const ownerOther = await context.newPage()
  await ownerOther.goto('/dono')
  await expect(
    ownerOther.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
  const staff = await context.newPage()
  await staffLogin(staff)
  const staffOther = await context.newPage()
  await staffOther.goto('/bartender/bar')
  await expect(
    staffOther.getByText(account.login, { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(
    ownerOther.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  await expect(
    staffOther.getByText(account.login, { exact: true })
  ).toBeVisible()
  await ownerLogin(page)
  await staff.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(staffOther.getByLabel('Senha', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
  expect(state.revoked).toEqual(['owner', 'staff'])
})

test('expiração de oito horas e revogação ainda exigem novo acesso', async ({
  page,
  context,
}) => {
  const state = await setup(context)
  await page.clock.install()
  await ownerLogin(page)
  await page.clock.fastForward(28801000)
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  const staff = await context.newPage()
  await staffLogin(staff)
  state.staff = false
  await staff.reload()
  await expect(staff.getByLabel('Senha', { exact: true })).toBeVisible()
  await expect(
    staff.getByRole('heading', { name: 'Retirada de pedidos', exact: true })
  ).toHaveCount(0)
})

test('pedidos e reservas do cliente em outra aba preservam dono e bartender', async ({
  page,
  context,
}) => {
  const state = await setup(context)
  await ownerLogin(page)
  const staff = await context.newPage()
  await staffLogin(staff)
  const customer = await context.newPage()
  await customer.goto('/')
  await customer.evaluate(async (api) => {
    const create = await fetch(`${api}/pedido`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uuid_client: localStorage.getItem('uuid_cliente'),
        itens: [{ item_id: 1, quantidade: 1 }],
      }),
    })
    if (!create.ok) throw new Error('Pedido não criado')
    const payment = await fetch(`${api}/pedido/90/pagamento`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metodo: 'pix' }),
    })
    if (!payment.ok) throw new Error('Reserva não iniciada')
  }, API)
  await page.reload()
  await staff.reload()
  await expect(
    page.getByRole('heading', { name: 'Área do dono', exact: true })
  ).toBeVisible()
  await expect(staff.getByText(account.login, { exact: true })).toBeVisible()
  expect(state.ownerLogins).toBe(1)
  expect(state.staffLogins).toBe(1)
})
