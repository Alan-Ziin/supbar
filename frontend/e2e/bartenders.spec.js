import { test, expect } from '@playwright/test'

const passwordFormat =
  /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8}$/

async function createAccount(page, nome = 'Ana', sobrenome = 'D’Ávila') {
  await page
    .getByRole('button', { name: 'Novo bartender', exact: true })
    .click()
  const form = page.getByRole('dialog', {
    name: 'Criar conta de bartender',
    exact: true,
  })
  await form.getByLabel('Nome', { exact: true }).fill(nome)
  await form.getByLabel('Sobrenome', { exact: true }).fill(sobrenome)
  await form.getByRole('button', { name: 'Criar conta', exact: true }).click()
  const result = page.getByRole('dialog', {
    name: 'Acesso criado',
    exact: true,
  })
  await expect(result).toBeVisible()
  const login = await result.getByTestId('credential-login').innerText()
  const senha = await result.getByTestId('credential-password').innerText()
  expect(senha).toMatch(passwordFormat)
  await result
    .getByRole('button', { name: 'Concluir e fechar', exact: true })
    .click()
  await expect(page.getByText(senha, { exact: true })).toHaveCount(0)
  return { login, senha }
}

async function openLogin(page) {
  await page
    .getByRole('link', { name: 'Ver login simulado', exact: true })
    .click()
  await expect(page).toHaveURL(/\/previa\/bartender\/login$/)
}

async function submitLogin(page, credentials) {
  await page
    .getByLabel('Identificador de login', { exact: true })
    .fill(credentials.login)
  await page.getByLabel('Senha', { exact: true }).fill(credentials.senha)
  await page
    .getByRole('button', { name: 'Entrar na simulação', exact: true })
    .click()
}

test('lista nomes repetidos com logins distintos, filtra e não chama a API', async ({
  page,
}) => {
  const apiRequests = []
  page.on('request', (request) => {
    if (/\/api\/|supbar\.onrender\.com/.test(request.url()))
      apiRequests.push(request.url())
  })
  await page.goto('/dono/bartenders')
  await expect(
    page.getByText('Prévia com dados simulados', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('row').filter({ hasText: 'Lucas Almeida' })
  ).toHaveCount(2)
  await expect(page.getByText('bar.demo-101', { exact: true })).toBeVisible()
  await expect(page.getByText('bar.demo-102', { exact: true })).toBeVisible()
  await page.getByRole('searchbox').fill('marina')
  await expect(
    page.getByRole('row').filter({ hasText: 'Marina Costa' })
  ).toHaveCount(1)
  await expect(
    page.getByRole('row').filter({ hasText: 'Lucas Almeida' })
  ).toHaveCount(0)
  await page.getByRole('searchbox').fill('')
  await page.getByLabel('Filtrar contas por situação').selectOption('inactive')
  await expect(
    page.getByRole('row').filter({ hasText: 'Lucas Almeida' })
  ).toHaveCount(1)
  expect(apiRequests).toEqual([])
})

test('cria, exibe a senha uma vez e permite login sem substituir a chave do bar', async ({
  page,
}) => {
  await page.goto('/dono/bartenders')
  await page.evaluate(() =>
    sessionStorage.setItem('chave_bar', 'chave-legada-preservada')
  )
  const credentials = await createAccount(page)
  await expect(page.getByText('Ana D’Ávila', { exact: true })).toBeVisible()
  await openLogin(page)
  await submitLogin(page, credentials)
  await expect(
    page.getByRole('heading', { name: 'Login simulado concluído.' })
  ).toBeVisible()
  const browserData = await page.evaluate(() => ({
    chaveBar: sessionStorage.getItem('chave_bar'),
    local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage),
  }))
  expect(browserData.chaveBar).toBe('chave-legada-preservada')
  expect(browserData.local).not.toContain(credentials.senha)
  expect(browserData.session).not.toContain(credentials.senha)
})

test('redefinição conserva o login e invalida a senha anterior', async ({
  page,
}) => {
  await page.goto('/dono/bartenders')
  const credentials = await createAccount(page)
  const row = page.getByRole('row').filter({ hasText: credentials.login })
  await row.getByRole('button', { name: /Redefinir senha/ }).click()
  await page
    .getByRole('dialog', { name: 'Redefinir senha', exact: true })
    .getByRole('button', { name: 'Redefinir senha', exact: true })
    .click()
  const result = page.getByRole('dialog', {
    name: 'Senha redefinida',
    exact: true,
  })
  await expect(result).toBeVisible()
  const senha = await result.getByTestId('credential-password').innerText()
  expect(senha).toMatch(passwordFormat)
  expect(await result.getByTestId('credential-login').innerText()).toBe(
    credentials.login
  )
  expect(senha).not.toBe(credentials.senha)
  await result.getByRole('button', { name: 'Concluir e fechar' }).click()
  await expect(page.getByText(senha, { exact: true })).toHaveCount(0)
  await openLogin(page)
  await submitLogin(page, credentials)
  await expect(page.getByRole('alert')).toContainText(
    'Identificador ou senha incorretos, ou conta desativada.'
  )
  await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('')
  await submitLogin(page, { login: credentials.login, senha })
  await expect(
    page.getByRole('heading', { name: 'Login simulado concluído.' })
  ).toBeVisible()
})

test('desativar bloqueia o login e reativar conserva a credencial', async ({
  page,
}) => {
  await page.goto('/dono/bartenders')
  const credentials = await createAccount(page)
  let row = page.getByRole('row').filter({ hasText: credentials.login })
  await row.getByRole('button', { name: /^Desativar/ }).click()
  await page
    .getByRole('dialog', { name: 'Desativar conta', exact: true })
    .getByRole('button', { name: 'Desativar conta', exact: true })
    .click()
  await expect(row.getByText('Inativa', { exact: true })).toBeVisible()
  await openLogin(page)
  await submitLogin(page, credentials)
  await expect(page.getByRole('alert')).toContainText('conta desativada')
  await page
    .getByRole('navigation', { name: 'Prévia da equipe' })
    .getByRole('link', { name: 'Contas de bartenders' })
    .click()
  row = page.getByRole('row').filter({ hasText: credentials.login })
  await row.getByRole('button', { name: /^Ativar/ }).click()
  await page
    .getByRole('dialog', { name: 'Ativar conta', exact: true })
    .getByRole('button', { name: 'Ativar conta', exact: true })
    .click()
  await expect(row.getByText('Ativa', { exact: true })).toBeVisible()
  await openLogin(page)
  await submitLogin(page, credentials)
  await expect(
    page.getByRole('heading', { name: 'Login simulado concluído.' })
  ).toBeVisible()
})

test('área do dono mantém o cardápio existente e oferece a aba autenticada', async ({
  page,
}) => {
  await page.route('https://supbar.onrender.com/dono/verificar', (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route('https://supbar.onrender.com/dono/cardapio', (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          nome: 'Bebida existente',
          preco: '5.00',
          tipo: 'Bebidas',
          disponivel: true,
        },
      ],
    })
  )
  await page.route('https://supbar.onrender.com/dono/bartenders', (route) =>
    route.fulfill({ json: [] })
  )
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('chave-ficticia-do-teste')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByText('Bebida existente', { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Bartenders', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Contas de bartenders.' })
  ).toBeVisible()
  await expect(page.getByText('Bebida existente', { exact: true })).toBeHidden()
  await page
    .getByRole('navigation', { name: 'Seções da área do dono' })
    .getByRole('button', { name: 'Cardápio', exact: true })
    .click()
  await expect(
    page.getByText('Bebida existente', { exact: true })
  ).toBeVisible()
})

test('o acesso atual do bar continua separado do novo login', async ({
  page,
}) => {
  await page.goto('/bar')
  await expect(
    page.getByRole('heading', { name: 'Área do bar', exact: true })
  ).toBeVisible()
  await expect(
    page.getByPlaceholder('Chave do bar', { exact: true })
  ).toBeVisible()
  await page.goto('/previa/bartender/login')
  await expect(
    page.getByRole('heading', { name: 'Entrar como bartender.' })
  ).toBeVisible()
  await expect(
    page.getByText('Prévia com dados simulados', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'O acesso atual continua disponível.' })
  ).toHaveAttribute('href', '/bar')
})

test('layouts de gestão e login não têm rolagem horizontal', async ({
  page,
}, testInfo) => {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/dono/bartenders')
  await expect(page.getByText('bar.demo-101', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.qa-artifacts/contas-${testInfo.project.name}.png`,
    fullPage: true,
  })
  await openLogin(page)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.qa-artifacts/login-${testInfo.project.name}.png`,
    fullPage: true,
  })
  expect(errors).toEqual([])
})
