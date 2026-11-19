import { test, expect } from '@playwright/test'
import { OWNER_TEST_TOKEN, ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
const products = [
  {
    id: 1,
    nome: 'Água mineral',
    preco: '6.00',
    tipo: 'Bebidas',
    disponivel: true,
  },
  {
    id: 2,
    nome: 'Combo: vodka + energético',
    preco: '85.00',
    tipo: 'Combos',
    disponivel: true,
  },
  {
    id: 3,
    nome: 'Cerveja lata 350 ml',
    preco: '12.00',
    tipo: 'Bebidas',
    disponivel: false,
  },
]
const order = {
  id: 54,
  status: 'aguardando',
  itens: [
    { nome: 'Combo: vodka + energético', quantidade: 1 },
    { nome: 'Água mineral', quantidade: 2 },
  ],
}
const bartender = {
  id: 12,
  login: 'joao.silva.12',
  nome: 'Joao',
  sobrenome: 'Silva',
  ativo: true,
}

test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
})

async function capture(page, name, testInfo) {
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(
    page.getByRole('link', { name: 'Pular para o conteúdo', exact: true })
  ).not.toBeInViewport()
  await page.screenshot({
    path: `docs/capturas/${name}-${testInfo.project.name}.png`,
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
  })
}
async function assertUsable(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  const smallControls = await page
    .locator('button, input:not([type="checkbox"]), select')
    .evaluateAll((elements) =>
      elements
        .filter(
          (element) =>
            element.getClientRects().length &&
            element.getBoundingClientRect().height < 48
        )
        .map((element) => element.outerHTML)
    )
  expect(smallControls).toEqual([])
  await expect(page.locator('.ops-app')).toHaveCSS('color', 'rgb(31, 30, 254)')
  await expect(page.locator('.ops-header')).toHaveCSS(
    'background-color',
    'rgb(31, 30, 254)'
  )
}

test('acessos da equipe cabem em 320 px com fontes de reserva e movimento reduzido', async ({
  page,
}) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.setViewportSize({ width: 320, height: 760 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const path of ['/dono', '/bar', '/bartender/login']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await assertUsable(page)
    await expect(page.locator('.ops-access-card, .staff-login-card')).toHaveCSS(
      'box-shadow',
      'none'
    )
    const input = page.locator('input').first()
    await input.focus()
    await expect(input).toHaveCSS('outline-color', 'rgb(31, 30, 254)')
  }
})
async function ownerLogin(page) {
  await page.route(`${API}/dono/verificar`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes/sair`, (route) =>
    route.fulfill({ json: { ok: true } })
  )
  await page.route(`${API}/dono/sessoes`, (route) => {
    expect(route.request().headers()['x-api-key']).toBe('chave-dono-ficticia')
    return route.fulfill({ json: ownerSessionResponse })
  })
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('chave-dono-ficticia')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(
    page.getByRole('navigation', { name: 'Seções da área do dono' })
  ).toBeVisible()
}
async function seedBar(page, individual = false) {
  await page.addInitScript((useToken) => {
    sessionStorage.setItem('chave_bar', 'chave-legada')
    if (useToken)
      sessionStorage.setItem(
        'supbar.bartender.session.v1',
        JSON.stringify({
          access_token: 'token-do-teste',
          expires_at: Date.now() + 28800000,
        })
      )
  }, individual)
  if (individual)
    await page.route(`${API}/bartenders/me`, (route) =>
      route.fulfill({ json: bartender })
    )
}
async function scanner(page, denied = false) {
  await page.route('**/*react-qr-scanner*.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    import React from '/node_modules/.vite/deps/react.js';
    let deny = ${denied};
    export function Scanner({onScan, onError}) {
      return React.createElement('button', {
        ref: node => { if (node && deny) { deny = false; queueMicrotask(() => onError({kind: 'permission-denied', message: 'Permission denied'})); } },
        onClick: () => onScan([{rawValue:'codigo-do-teste'}])
      }, 'Ler QR de teste');
    }`,
    })
  )
}
async function readOrder(page, individual = false) {
  await seedBar(page, individual)
  await scanner(page)
  await page.goto(individual ? '/bartender/bar' : '/bar')
  await page.getByRole('button', { name: 'Ler QR de teste' }).click()
}

test('dono cria, edita, cancela edição, pausa e disponibiliza com os contratos existentes', async ({
  page,
}, testInfo) => {
  let current = structuredClone(products)
  const mutations = []
  await page.route(`${API}/dono/cardapio**`, async (route) => {
    const request = route.request()
    expect(request.headers().authorization).toBe(`Bearer ${OWNER_TEST_TOKEN}`)
    expect(request.headers()['x-api-key']).toBeUndefined()
    if (request.method() === 'GET') return route.fulfill({ json: current })
    const body = request.postDataJSON()
    mutations.push({ path: new URL(request.url()).pathname, body })
    const id = Number(new URL(request.url()).pathname.split('/')[3])
    let item
    if (request.url().endsWith('/disponibilidade')) {
      item = current.find((product) => product.id === id)
      item.disponivel = body.disponivel
    } else if (request.url().endsWith('/editar')) {
      item = current.find((product) => product.id === id)
      Object.assign(item, body)
    } else {
      item = { id: 4, ...body }
      current.push(item)
    }
    await route.fulfill({ json: item })
  })
  await ownerLogin(page)
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
  await expect(page.getByLabel('Acesso conectado')).toContainText('Dono')
  await assertUsable(page)
  await capture(page, 'dono', testInfo)
  await page.getByLabel('Nome', { exact: true }).fill('Refrigerante lata')
  await page.getByLabel('Preço (R$)', { exact: true }).fill('9.50')
  await page
    .getByRole('combobox', { name: 'Categoria', exact: true })
    .selectOption('Bebidas')
  await page
    .getByRole('button', { name: 'Cadastrar produto', exact: true })
    .click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Produto cadastrado!' })
  ).toBeVisible()
  const row = page.getByRole('listitem').filter({
    has: page.getByRole('heading', {
      name: 'Refrigerante lata',
      exact: true,
    }),
  })
  await row.getByRole('button', { name: /^Editar/ }).click()
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused()
  await page.getByLabel('Preço (R$)', { exact: true }).fill('10.00')
  await page
    .getByRole('button', { name: 'Salvar alterações', exact: true })
    .click()
  await expect(row).toContainText('R$ 10,00')
  await row.getByRole('button', { name: /^Editar/ }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Não salvar')
  await page
    .getByRole('button', { name: 'Cancelar edição', exact: true })
    .click()
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('')
  await row.getByRole('button', { name: /^Pausar/ }).click()
  await expect(row.getByText('Indisponível', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: /^Disponibilizar/ }).click()
  await expect(row.getByText('Disponível', { exact: true })).toBeVisible()
  expect(mutations).toEqual([
    {
      path: '/dono/cardapio',
      body: {
        nome: 'Refrigerante lata',
        preco: '9.50',
        tipo: 'Bebidas',
        disponivel: true,
      },
    },
    {
      path: '/dono/cardapio/4/editar',
      body: {
        nome: 'Refrigerante lata',
        preco: '10.00',
        tipo: 'Bebidas',
        disponivel: true,
      },
    },
    { path: '/dono/cardapio/4/disponibilidade', body: { disponivel: false } },
    { path: '/dono/cardapio/4/disponibilidade', body: { disponivel: true } },
  ])
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(
    page.getByLabel('Chave de acesso', { exact: true })
  ).toBeVisible()
})

test('dono apresenta carregamento, falha e lista vazia com recuperação explícita', async ({
  page,
}) => {
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  let calls = 0
  await page.route(`${API}/dono/cardapio`, async (route) => {
    calls++
    if (calls === 1) {
      await waiting
      return route.abort()
    }
    return route.fulfill({ json: [] })
  })
  await ownerLogin(page)
  await expect(
    page.getByText('Carregando produtos...', { exact: true })
  ).toBeVisible()
  await expect(page.getByLabel('Nome', { exact: true })).toBeDisabled()
  release()
  await expect(page.getByRole('alert')).toContainText(
    'Não foi possível carregar os produtos.'
  )
  await page.getByRole('button', { name: 'Tentar carregar novamente' }).click()
  await expect(
    page.getByRole('heading', { name: 'Nenhum produto cadastrado.' })
  ).toBeVisible()
  await expect(page.getByLabel('Nome', { exact: true })).toBeEnabled()
})

test('falha ao salvar produto orienta atualizar a lista sem repetir a criação', async ({
  page,
}, testInfo) => {
  let saved = false
  let posts = 0
  const created = {
    id: 4,
    nome: 'Refrigerante lata',
    preco: '9.50',
    tipo: 'Bebidas',
    disponivel: true,
  }
  await page.route(`${API}/dono/cardapio`, (route) => {
    if (route.request().method() === 'POST') {
      saved = true
      posts++
      return route.abort()
    }
    return route.fulfill({ json: saved ? [...products, created] : products })
  })
  await ownerLogin(page)
  await page.getByLabel('Nome', { exact: true }).fill(created.nome)
  await page.getByLabel('Preço (R$)', { exact: true }).fill(created.preco)
  await page
    .getByRole('combobox', { name: 'Categoria', exact: true })
    .selectOption('Bebidas')
  await page
    .getByRole('button', { name: 'Cadastrar produto', exact: true })
    .click()
  await expect(page.getByRole('alert')).toContainText(
    'atualize a lista antes de tentar novamente'
  )
  await capture(page, 'falha-conexao', testInfo)
  expect(posts).toBe(1)
  await page
    .getByRole('button', { name: 'Atualizar lista', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: created.nome, exact: true })
  ).toBeVisible()
  expect(posts).toBe(1)
})

test('acessos por chave e login individual são legíveis e confortáveis no celular', async ({
  page,
}, testInfo) => {
  await page.goto('/dono')
  await assertUsable(page)
  await page.goto('/bar')
  await assertUsable(page)
  await page.goto('/bartender/login')
  await expect(
    page.getByRole('heading', { name: 'Entrar como bartender.' })
  ).toBeVisible()
  await assertUsable(page)
  await capture(page, 'bartender-login', testInfo)
  await page.setViewportSize({ width: 320, height: 760 })
  for (const path of ['/dono', '/bar', '/bartender/login']) {
    await page.goto(path)
    await assertUsable(page)
  }
})

test('câmera bloqueada orienta liberar a permissão e permite tentar novamente', async ({
  page,
}, testInfo) => {
  await seedBar(page)
  await scanner(page, true)
  await page.goto('/bar')
  await expect(page.getByRole('alert')).toContainText(
    'Permita o uso da câmera.'
  )
  await expect(page.getByRole('alert')).toContainText(
    'permissões do site no navegador'
  )
  await assertUsable(page)
  await capture(page, 'camera-bloqueada', testInfo)
  await page.getByRole('button', { name: 'Tentar câmera novamente' }).click()
  await expect(
    page.getByRole('button', { name: 'Ler QR de teste' })
  ).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect
    .poll(() =>
      page
        .locator('.ops-camera-frame')
        .evaluate(
          (element) => getComputedStyle(element, '::after').animationName
        )
    )
    .toBe('ops-scan')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect
    .poll(() =>
      page
        .locator('.ops-camera-frame')
        .evaluate((element) => getComputedStyle(element, '::after').display)
    )
    .toBe('none')
})

for (const [status, title, name] of [
  [404, 'QR inválido.', 'qr-invalido'],
  [409, 'Esse pedido já foi retirado.', 'ja-retirado'],
]) {
  test(`retirada destaca ${status} e oferece nova leitura`, async ({
    page,
  }, testInfo) => {
    await page.route(`${API}/retirada/codigo-do-teste`, (route) =>
      route.fulfill({ status, json: { detail: 'Resposta de teste' } })
    )
    await readOrder(page)
    await expect(
      page.getByRole('heading', { name: title, exact: true })
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Confirmar retirada', exact: true })
    ).toHaveCount(0)
    await assertUsable(page)
    await capture(page, name, testInfo)
    await page
      .getByRole('button', { name: 'Ler outro QR', exact: true })
      .click()
    await expect(
      page.getByRole('button', { name: 'Ler QR de teste' })
    ).toBeVisible()
  })
}

test('bar mantém itens visíveis, permite cancelar e só confirma após a segunda etapa', async ({
  page,
}, testInfo) => {
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  let posts = 0
  await page.route(`${API}/retirada/codigo-do-teste`, async (route) => {
    expect(route.request().headers()['x-api-key']).toBe('chave-legada')
    if (route.request().method() === 'POST') {
      posts++
      await waiting
    }
    await route.fulfill({
      json:
        route.request().method() === 'POST'
          ? { id: order.id, status: 'retirado' }
          : order,
    })
  })
  await readOrder(page)
  await expect(page.getByText('2x Água mineral', { exact: true })).toBeVisible()
  await page
    .getByRole('button', { name: 'Confirmar retirada', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Sim, retirar', exact: true })
  ).toBeFocused()
  await assertUsable(page)
  await capture(page, 'bar', testInfo)
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  expect(posts).toBe(0)
  await expect(
    page.getByRole('button', { name: 'Confirmar retirada', exact: true })
  ).toBeFocused()
  await page
    .getByRole('button', { name: 'Confirmar retirada', exact: true })
    .click()
  await page.getByRole('button', { name: 'Sim, retirar', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Confirmando...', exact: true })
  ).toBeDisabled()
  await expect(page.getByRole('status')).toContainText('Registrando a retirada')
  release()
  await expect(
    page.getByRole('heading', { name: 'Pedido retirado!', exact: true })
  ).toBeVisible()
  await expect(page.locator('.ops-result-success .ops-eyebrow')).toHaveCSS(
    'color',
    'rgb(232, 232, 255)'
  )
  await capture(page, 'retirada-sucesso', testInfo)
  expect(posts).toBe(1)
  await page.getByRole('button', { name: 'Ler outro QR', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Ler QR de teste' })
  ).toBeVisible()
})

test('bartender conectado é identificado pelo nome e login sem expor credenciais', async ({
  page,
}, testInfo) => {
  await page.route(`${API}/retirada/codigo-do-teste`, (route) => {
    expect(route.request().headers().authorization).toBe(
      'Bearer token-do-teste'
    )
    expect(route.request().headers()['x-api-key']).toBeUndefined()
    return route.fulfill({ json: order })
  })
  await readOrder(page, true)
  await expect(page.getByLabel('Acesso conectado')).toContainText('Joao Silva')
  await expect(page.getByLabel('Acesso conectado')).toContainText(
    bartender.login
  )
  await expect(
    page.getByRole('button', { name: 'Sair', exact: true })
  ).toBeVisible()
  await assertUsable(page)
  await capture(page, 'bartender-bar', testInfo)
})

test('falha no POST não repete a retirada; a recuperação consulta o estado primeiro', async ({
  page,
}) => {
  const methods = []
  await page.route(`${API}/retirada/codigo-do-teste`, (route) => {
    const method = route.request().method()
    methods.push(method)
    if (method === 'POST') return route.abort()
    return methods.length === 1
      ? route.fulfill({ json: order })
      : route.fulfill({
          status: 409,
          json: { detail: 'O pedido já foi retirado' },
        })
  })
  await readOrder(page)
  await page
    .getByRole('button', { name: 'Confirmar retirada', exact: true })
    .click()
  await page.getByRole('button', { name: 'Sim, retirar', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(
    'A confirmação pode ter sido recebida.'
  )
  expect(methods).toEqual(['GET', 'POST'])
  await page
    .getByRole('button', { name: 'Consultar pedido novamente', exact: true })
    .click()
  await expect(
    page.getByRole('heading', {
      name: 'Esse pedido já foi retirado.',
      exact: true,
    })
  ).toBeVisible()
  expect(methods).toEqual(['GET', 'POST', 'GET'])
})

test('hover é aplicado com mouse e não altera os botões em dispositivos de toque', async ({
  page,
}) => {
  const fineHover = await page.evaluate(
    () => matchMedia('(hover: hover) and (pointer: fine)').matches
  )
  async function assertHover(button) {
    const appearance = async () =>
      button.evaluate(async (element) => {
        await Promise.all(
          element.getAnimations().map((animation) => animation.finished)
        )
        const style = getComputedStyle(element)
        return [style.backgroundColor, style.boxShadow, style.transform]
      })
    await page.mouse.move(0, 0)
    const base = await appearance()
    await button.hover()
    const hovered = await appearance()
    if (fineHover) expect(hovered).not.toEqual(base)
    else expect(hovered).toEqual(base)
  }

  await page.route(`${API}/retirada/codigo-do-teste`, (route) =>
    route.fulfill({ json: order })
  )
  await readOrder(page)
  await assertHover(page.getByRole('button', { name: 'Sair', exact: true }))
  await assertHover(
    page.getByRole('button', { name: 'Confirmar retirada', exact: true })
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
    route.fulfill({ json: products })
  )
  await page.route(`${API}/dono/bartenders`, (route) =>
    route.fulfill({ json: [bartender] })
  )
  await page.goto('/dono')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('owner-test-key')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: /Bartenders/ }).click()
  await page
    .getByRole('button', { name: 'Novo bartender', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nome', { exact: true }).fill('Joao')
  await dialog.getByLabel('Sobrenome', { exact: true }).fill('Silva')
  await assertHover(
    dialog.getByRole('button', { name: 'Criar conta', exact: true })
  )
  await assertHover(
    dialog.getByRole('button', { name: 'Cancelar', exact: true })
  )
  await assertHover(dialog.getByRole('button', { name: 'Fechar', exact: true }))
})
