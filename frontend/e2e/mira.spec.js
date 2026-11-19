import { test, expect } from '@playwright/test'
import { ownerSessionResponse } from './helpers/ownerSession'

const API = 'https://supbar.onrender.com'
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('uuid_cliente', 'cliente-do-teste')
  )
  await page.route(`${API}/**`, (route) =>
    route.fulfill({
      status: 501,
      json: { detail: 'Rota não prevista no teste' },
    })
  )
  await page.route(`${API}/cardapio`, (route) =>
    route.fulfill({
      json: [{ id: 1, nome: 'Água mineral', preco: '6.00', tipo: 'Bebidas' }],
    })
  )
  await page.route(`${API}/clientes/cliente-do-teste/pedidos`, (route) =>
    route.fulfill({ json: [] })
  )
})

test('Mira usa hero azul liso sem baixar foto e pausa as seis animações fora dele', async ({
  page,
}) => {
  const heroImages = []
  page.on('request', (request) => {
    if (/supbarHero/.test(request.url())) heroImages.push(request.url())
  })
  await page.goto('/')
  const stars = page.locator('.mira-star, .mira-eye')
  await expect(stars).toHaveCount(6)
  await expect(page.locator('.hero-image-wrap')).toHaveCSS(
    'background-color',
    'rgb(31, 30, 254)'
  )
  await expect(page.locator('.hero-image-wrap img')).toHaveCount(0)
  for (const pseudo of ['::before', '::after']) {
    expect(
      await page
        .locator('.hero-image-wrap')
        .evaluate((el, part) => getComputedStyle(el, part).content, pseudo)
    ).toBe('none')
  }
  expect(heroImages).toEqual([])
  await page
    .getByRole('button', { name: 'Pausar animações', exact: true })
    .click()
  for (const element of await stars.all())
    await expect(element).toHaveCSS('animation-play-state', 'paused')
  await page
    .getByRole('button', { name: 'Retomar animações', exact: true })
    .click()
  for (const element of await stars.all())
    await expect(element).toHaveCSS('animation-play-state', 'running')
  await page.locator('.site-footer').scrollIntoViewIfNeeded()
  for (const element of await stars.all())
    await expect(element).toHaveCSS('animation-play-state', 'paused')
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  for (const element of await stars.all())
    await expect(element).toHaveCSS('animation-play-state', 'running')
})

test('olhos seguem só o mouse, respeitam pausa, toque e movimento reduzido', async ({
  page,
}) => {
  await page.goto('/')
  const hero = page.locator('.hero-image-wrap')
  await hero.dispatchEvent('pointermove', {
    pointerType: 'mouse',
    clientX: 200,
    clientY: 300,
  })
  await expect
    .poll(() => hero.evaluate((el) => el.style.getPropertyValue('--ex')))
    .not.toBe('')
  await page
    .getByRole('button', { name: 'Pausar animações', exact: true })
    .click()
  const before = await hero.getAttribute('style')
  await hero.dispatchEvent('pointermove', {
    pointerType: 'mouse',
    clientX: 250,
    clientY: 400,
  })
  await expect(hero).toHaveAttribute('style', before)
  await page
    .getByRole('button', { name: 'Retomar animações', exact: true })
    .click()
  await hero.dispatchEvent('pointerout', { pointerType: 'mouse' })
  await hero.dispatchEvent('pointermove', {
    pointerType: 'touch',
    clientX: 250,
    clientY: 400,
  })
  expect(await hero.evaluate((el) => el.style.getPropertyValue('--ex'))).toBe(
    '0'
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await hero.dispatchEvent('pointermove', {
    pointerType: 'mouse',
    clientX: 250,
    clientY: 400,
  })
  expect(await hero.evaluate((el) => el.style.getPropertyValue('--ex'))).toBe(
    '0'
  )
  for (const decoration of await page.locator('.mira-star, .mira-eye').all()) {
    await expect(decoration).toHaveCSS('animation-name', 'none')
    await expect(decoration).toHaveCSS('will-change', 'auto')
  }
})

test('identidade azul é compartilhada com o acesso e o portal da área do dono', async ({
  page,
}) => {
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
  await page.route(`${API}/dono/bartenders`, (route) =>
    route.fulfill({ json: [] })
  )
  await page.goto('/dono')
  await expect(page.locator('.ops-app')).toHaveCSS('color', 'rgb(31, 30, 254)')
  await page
    .getByLabel('Chave de acesso', { exact: true })
    .fill('chave-ficticia')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Bartenders', exact: true }).click()
  await page
    .getByRole('button', { name: 'Novo bartender', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toHaveCSS('color', 'rgb(31, 30, 254)')
  await expect(page.locator('.dialog-backdrop')).toHaveCSS(
    'background-color',
    'rgba(31, 30, 254, 0.4)'
  )
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Criar conta', exact: true })
  ).toHaveCSS('background-color', 'rgb(232, 232, 255)')
})

test('título do hero cabe sem cortar texto mesmo com fontes de reserva', async ({
  page,
}) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  for (const width of [320, 360, 390, 650, 651, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const cropped = await page
      .locator('.hero-line > span')
      .evaluateAll((lines) =>
        lines
          .filter((line) => {
            const range = document.createRange()
            range.selectNodeContents(line)
            return (
              range.getBoundingClientRect().right >
              line.parentElement.getBoundingClientRect().right + 1
            )
          })
          .map((line) => line.textContent)
      )
    expect(cropped, `Texto em ${width} px`).toEqual([])
  }
})
