import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const SESSION_KEY = 'supbar.bartender.session.v1'
const account = {
  id: 12,
  login: 'joao.silva.12',
  nome: 'Joao',
  sobrenome: 'Silva',
  ativo: true,
  criado_em: '2026-10-25T12:00:00Z',
}
const token = 'token-exclusivo-do-teste'
const loginResponse = {
  access_token: token,
  token_type: 'bearer',
  expires_in: 28800,
  bartender: account,
}

// Nenhuma chamada deste arquivo chega ao backend, mesmo em regressões de rota.
test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
})

async function ownerLogin(page) {
  await page.route(`${API}/dono/verificar`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes/sair`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes`, async (route) => {
    expect(route.request().headers()['x-api-key']).toBe('chave-dono-ficticia')
    await route.fulfill({ json: ownerSessionResponse })
  })
  await page.route(`${API}/dono/cardapio`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('chave-dono-ficticia')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Bartenders', exact: true }).click()
}

async function seedSession(page, expiresAt = Date.now() + 28800000) {
  await page.addInitScript(
    ({ key, accessToken, expires }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ access_token: accessToken, expires_at: expires })
      )
      sessionStorage.setItem('chave_bar', 'chave-legada')
    },
    { key: SESSION_KEY, accessToken: token, expires: expiresAt }
  )
}

async function mockMe(page, status = 200) {
  await page.route(`${API}/bartenders/me`, async (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${token}`)
    expect(route.request().headers()['x-api-key']).toBeUndefined()
    await route.fulfill({
      status,
      json: status === 200 ? account : { detail: 'Sessão inválida' },
    })
  })
}

// Substitui apenas a câmera no teste. A tela e suas chamadas de retirada são reais.
async function mockScanner(page) {
  await page.route('**/*react-qr-scanner*.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import React from '/node_modules/.vite/deps/react.js'; export function Scanner({onScan}) { return React.createElement('button', {onClick: () => onScan([{rawValue:'codigo-do-teste'}])}, 'Ler QR de teste') }`,
    })
  )
}

async function assertLoggedOut(page) {
  await expect(page).toHaveURL(/\/bartender\/login$/)
  await expect(
    page.getByRole('heading', { name: 'Entrar como bartender.' })
  ).toBeVisible()
  expect(
    await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)
  ).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('chave_bar'))).toBe(
    'chave-legada'
  )
}

async function assertDialogTouchTargets(dialog) {
  await expect(dialog).toBeVisible()
  expect(
    await dialog.evaluate((element) => Boolean(element.closest('.ops-app')))
  ).toBe(false)
  const undersized = await dialog
    .locator('button, input, select, textarea')
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length)
        .map((element) => ({
          control: element.getAttribute('aria-label') || element.tagName,
          height: element.getBoundingClientRect().height,
          width: element.getBoundingClientRect().width,
        }))
        .filter((size) => size.height < 48 || size.width < 48)
    )
  expect(undersized).toEqual([])
}

test('dono autentica, lista, cria, copia, altera status e redefine usando contratos reais', async ({
  page,
  context,
}, testInfo) => {
  async function capture(name) {
    if ((await page.getByRole('dialog').count()) === 0) {
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: 'instant' })
      )
      await expect(
        page.getByRole('link', { name: 'Pular para o conteúdo', exact: true })
      ).not.toBeInViewport()
    }
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: `docs/capturas/${name}-${testInfo.project.name}.png`,
      fullPage: (await page.getByRole('dialog').count()) === 0,
      scale: 'css',
      animations: 'disabled',
    })
  }
  const calls = []
  let active = true
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.route(`${API}/dono/bartenders**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    expect(request.headers().authorization).toBe(`Bearer ${OWNER_TEST_TOKEN}`)
    expect(request.headers()['x-api-key']).toBeUndefined()
    calls.push({ path, method: request.method(), body: request.postDataJSON() })
    if (path.endsWith('/status')) {
      active = request.postDataJSON().ativo
      return route.fulfill({ json: { ...account, ativo: active } })
    }
    if (path.endsWith('/redefinir-senha')) {
      expect(request.postData()).toBeNull()
      return route.fulfill({
        json: { ...account, ativo: active, senha_inicial: 'Br4@vO8z' },
      })
    }
    if (request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({
        nome: 'Joao',
        sobrenome: 'Silva',
      })
      return route.fulfill({
        status: 201,
        json: { ...account, senha_inicial: 'Ex7!mP2a' },
      })
    }
    return route.fulfill({ json: [] })
  })
  await page.goto('/dono')
  expect(calls).toEqual([])
  await ownerLogin(page)
  await expect(
    page.getByText('Prévia com dados simulados', { exact: true })
  ).toHaveCount(0)
  await page
    .getByRole('button', { name: 'Novo bartender', exact: true })
    .click()
  let dialog = page.getByRole('dialog')
  await assertDialogTouchTargets(dialog)
  await capture('bartender-criar')
  await dialog.getByLabel('Nome', { exact: true }).fill('Joao')
  await dialog.getByLabel('Sobrenome', { exact: true }).fill('Silva')
  await dialog.getByRole('button', { name: 'Criar conta', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Acesso criado', exact: true })
  await assertDialogTouchTargets(dialog)
  await expect(dialog.getByTestId('credential-password')).toHaveText('Ex7!mP2a')
  await expect(dialog.locator('.staff-credentials')).toHaveCSS(
    'background-color',
    'rgb(232, 232, 255)'
  )
  await capture('bartender-credenciais')
  await dialog.getByRole('button', { name: 'Copiar dados de acesso' }).click()
  await expect(
    dialog.getByRole('button', { name: 'Dados copiados' })
  ).toBeVisible()
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard.replace(/\r\n/g, '\n')).toBe(
    `Login: ${account.login}\nSenha: Ex7!mP2a`
  )
  await dialog.getByRole('button', { name: 'Concluir e fechar' }).click()
  await expect(page.getByText('Ex7!mP2a', { exact: true })).toHaveCount(0)
  await capture('bartenders-lista')
  const row = page.getByRole('row').filter({ hasText: account.login })
  for (const [action, title, status] of [
    ['Desativar', 'Desativar conta', 'Inativa'],
    ['Ativar', 'Ativar conta', 'Ativa'],
  ]) {
    await row.getByRole('button', { name: new RegExp(`^${action}`) }).click()
    await assertDialogTouchTargets(page.getByRole('dialog'))
    await page
      .getByRole('dialog')
      .getByRole('button', { name: title, exact: true })
      .click()
    await expect(row.getByText(status, { exact: true })).toBeVisible()
  }
  await row.getByRole('button', { name: /Redefinir senha/ }).click()
  await assertDialogTouchTargets(page.getByRole('dialog'))
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Redefinir senha', exact: true })
    .click()
  dialog = page.getByRole('dialog', { name: 'Senha redefinida', exact: true })
  await assertDialogTouchTargets(dialog)
  await expect(dialog.getByTestId('credential-password')).toHaveText('Br4@vO8z')
  await page.keyboard.press('Escape')
  await expect(page.getByText('Br4@vO8z', { exact: true })).toHaveCount(0)
  const storage = await page.evaluate(() =>
    JSON.stringify({ ...sessionStorage, ...localStorage })
  )
  expect(storage).not.toMatch(/Ex7!mP2a|Br4@vO8z|chave-dono-ficticia/)
  expect(calls.filter((call) => call.method === 'POST')).toHaveLength(4)
})

test('401 na gestão real retorna à chave do dono', async ({ page }) => {
  await page.route(`${API}/dono/bartenders`, (route) =>
    route.fulfill({ status: 401, json: { detail: 'Chave inválida' } })
  )
  await ownerLogin(page)
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(
    'Informe a chave novamente'
  )
  await expect(
    page.getByRole('button', { name: 'Novo bartender', exact: true })
  ).toHaveCount(0)
})

test('login real, /me, retomada e logout mantêm token separado e não persistem a senha', async ({
  page,
}, testInfo) => {
  await mockScanner(page)
  await mockMe(page)
  await page.route(`${API}/bartenders/login`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      login: account.login,
      senha: 'Ex7!mP2a',
    })
    expect(route.request().headers().authorization).toBeUndefined()
    await route.fulfill({ json: loginResponse })
  })
  let logout = false
  await page.route(`${API}/bartenders/logout`, async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postData()).toBeNull()
    expect(route.request().headers().authorization).toBe(`Bearer ${token}`)
    logout = true
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto('/bartender/login')
  await page.evaluate(() => sessionStorage.setItem('chave_bar', 'chave-legada'))
  await expect(
    page.getByText('Prévia com dados simulados', { exact: true })
  ).toHaveCount(0)
  await page
    .getByLabel('Identificador de login', { exact: true })
    .fill(account.login)
  await page.getByLabel('Senha', { exact: true }).fill('Ex7!mP2a')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page).toHaveURL(/\/bartender\/bar$/)
  await expect(page.getByText(account.login, { exact: true })).toBeVisible()
  let storage = await page.evaluate(() => ({
    local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage),
  }))
  expect(storage.local).toContain(token)
  expect(storage.session).not.toContain(token)
  expect(storage.session + storage.local).not.toContain('Ex7!mP2a')
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Retirada de pedidos', exact: true })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.qa-artifacts/bar-real-${testInfo.project.name}.png`,
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await assertLoggedOut(page)
  expect(logout).toBe(true)
})

test('login inválido limpa o campo de senha sem criar sessão', async ({
  page,
}) => {
  await page.route(`${API}/bartenders/login`, (route) =>
    route.fulfill({
      status: 401,
      json: { detail: 'Login ou senha inválidos.' },
    })
  )
  await page.goto('/bartender/login')
  await page.evaluate(() => sessionStorage.setItem('chave_bar', 'chave-legada'))
  await page
    .getByLabel('Identificador de login', { exact: true })
    .fill(account.login)
  await page.getByLabel('Senha', { exact: true }).fill('Er9!ad2a')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByText('Login ou senha inválidos.', { exact: true })
  ).toBeVisible()
  await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('')
  await assertLoggedOut(page)
})

test('401 em /me remove sessão revogada e bloqueia o scanner', async ({
  page,
}) => {
  await seedSession(page)
  await mockMe(page, 401)
  await page.goto('/bartender/bar')
  await assertLoggedOut(page)
  await expect(
    page.getByRole('heading', { name: 'Retirada de pedidos', exact: true })
  ).toHaveCount(0)
})

for (const method401 of [null, 'GET', 'POST']) {
  test(`retirada com Bearer: ${method401 ? `401 no ${method401} retorna ao login` : 'consulta e confirma no servidor configurado'}`, async ({
    page,
  }) => {
    await seedSession(page)
    await mockMe(page)
    await mockScanner(page)
    const methods = []
    await page.route(`${API}/retirada/codigo-do-teste`, async (route) => {
      const request = route.request()
      methods.push(request.method())
      expect(request.headers().authorization).toBe(`Bearer ${token}`)
      expect(request.headers()['x-api-key']).toBeUndefined()
      if (request.method() === method401)
        return route.fulfill({
          status: 401,
          json: { detail: 'Sessão revogada' },
        })
      await route.fulfill({
        json: {
          id: 54,
          status: request.method() === 'POST' ? 'retirado' : 'aguardando',
          itens: [{ nome: 'Água', quantidade: 2 }],
        },
      })
    })
    await page.goto('/bartender/bar')
    await page.getByRole('button', { name: 'Ler QR de teste' }).click()
    if (method401 === 'GET') return assertLoggedOut(page)
    await expect(page.getByText('2x Água', { exact: true })).toBeVisible()
    await page
      .getByRole('button', { name: 'Confirmar retirada', exact: true })
      .click()
    await page
      .getByRole('button', { name: 'Sim, retirar', exact: true })
      .click()
    if (method401 === 'POST') await assertLoggedOut(page)
    else {
      await expect(
        page.getByText('Pedido retirado!', { exact: true })
      ).toBeVisible()
      expect(methods).toEqual(['GET', 'POST'])
    }
  })
}

test('logout sem conexão ainda encerra a sessão local', async ({ page }) => {
  await seedSession(page)
  await mockMe(page)
  await mockScanner(page)
  await page.route(`${API}/bartenders/logout`, (route) => route.abort())
  await page.goto('/bartender/bar')
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await assertLoggedOut(page)
  await expect(page.getByRole('alert')).toContainText(
    'Você saiu deste navegador'
  )
})

test('sessão expirada retorna ao login sem usar a chave legada', async ({
  page,
}) => {
  await seedSession(page, Date.now() - 1000)
  const requests = []
  page.on('request', (request) => {
    if (request.url().startsWith(API)) requests.push(request.url())
  })
  await page.goto('/bartender/bar')
  await assertLoggedOut(page)
  expect(requests).toEqual([])
})

test('bar legado usa somente chave, inclusive no POST com origem configurada', async ({
  page,
}) => {
  await seedSession(page)
  await mockScanner(page)
  const methods = []
  await page.route(`${API}/retirada/codigo-do-teste`, async (route) => {
    const request = route.request()
    expect(request.headers()['x-api-key']).toBe('chave-legada')
    expect(request.headers().authorization).toBeUndefined()
    methods.push(request.method())
    await route.fulfill({ json: { id: 54, status: 'aguardando', itens: [] } })
  })
  await page.goto('/bar')
  await page.getByRole('button', { name: 'Ler QR de teste' }).click()
  await page
    .getByRole('button', { name: 'Confirmar retirada', exact: true })
    .click()
  await page.getByRole('button', { name: 'Sim, retirar', exact: true }).click()
  await expect(
    page.getByText('Pedido retirado!', { exact: true })
  ).toBeVisible()
  expect(methods).toEqual(['GET', 'POST'])
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  expect(
    await page.evaluate(
      (key) =>
        JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(key))
          .access_token,
      SESSION_KEY
    )
  ).toBe(token)
})

test('links antigos abrem os acessos reais sem exibir contas fictícias', async ({
  page,
}) => {
  await page.goto('/dono/bartenders')
  await expect(page).toHaveURL(/\/dono$/)
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
  await expect(page.getByText('bar.demo-101', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /prévia/i })).toHaveCount(0)
  await page.goto('/previa/bartender/login')
  await expect(page).toHaveURL(/\/bartender\/login$/)
  await expect(
    page.getByRole('button', { name: 'Entrar', exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('Prévia com dados simulados', { exact: true })
  ).toHaveCount(0)
})
