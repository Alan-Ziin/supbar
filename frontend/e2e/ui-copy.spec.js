import { test, expect } from '@playwright/test'

const API = 'https://supbar.onrender.com'
test.beforeEach(async ({ page }) => {
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
})
async function capture(page, name, testInfo) {
  const mobile = testInfo.project.name === 'mobile'
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto'
  })
  if (mobile) await page.locator('.site-footer').scrollIntoViewIfNeeded()
  else
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.screenshot({
    path: `docs/capturas/${name}-${testInfo.project.name}.png`,
    fullPage: !mobile,
    scale: 'css',
    animations: 'disabled',
  })
}

test('cardápio e pedidos removem os textos redundantes e compartilham o novo rodapé', async ({
  page,
}, testInfo) => {
  await page.route(`${API}/clientes`, (route) =>
    route.fulfill({ json: { uuid: 'cliente-do-teste' } })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          nome: 'Água mineral',
          preco: '6.00',
          tipo: 'Bebidas',
          disponivel: true,
        },
      ],
    })
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Água mineral', exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('A festa continua.', { exact: true })
  ).toHaveCount(0)
  await expect(page.locator('.how-it-works')).toHaveCount(0)
  await expect(page.locator('.site-footer')).toContainText(
    'Todos os direitos reservados.'
  )
  await expect(
    page.getByText('Feito para brindar.', { exact: true })
  ).toHaveCount(0)
  await capture(page, 'cardapio', testInfo)
  const mobileNav = page.getByRole('navigation', {
    name: 'Navegação no celular',
  })
  if (await mobileNav.isVisible())
    await mobileNav
      .getByRole('button', { name: 'Pedidos', exact: true })
      .click()
  else
    await page
      .getByRole('button', { name: 'Meus pedidos', exact: true })
      .click()
  await expect(
    page.getByRole('heading', { name: 'Seus pedidos.', exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('Tudo por aqui, sem perder o ritmo da festa.', {
      exact: true,
    })
  ).toHaveCount(0)
  await expect(page.locator('.site-footer')).toContainText(
    'Todos os direitos reservados.'
  )
  await capture(page, 'meus-pedidos', testInfo)
})

test('login do bartender tem título e descrição centralizados sem os blocos removidos', async ({
  page,
}) => {
  for (const path of ['/bartender/login']) {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { name: 'Entrar como bartender.' })
    ).toBeVisible()
    await expect(
      page.getByText('Um login só seu.', { exact: true })
    ).toHaveCount(0)
    await expect(
      page.getByText('Sua senha de 8 caracteres.', { exact: true })
    ).toHaveCount(0)
    const intro = page.locator('.staff-login-intro')
    await expect(intro).toHaveCSS('text-align', 'center')
    const position = await intro.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return { center: rect.x + rect.width / 2, expected: innerWidth / 2 }
    })
    expect(Math.abs(position.center - position.expected)).toBeLessThan(2)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
  }
})
