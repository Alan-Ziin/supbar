import test from 'node:test'
import assert from 'node:assert/strict'

async function ambiente(t) {
  for (const name of ['window', 'document']) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
  const scripts = []
  globalThis.window = {}
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'script')
      return {
        remove() {
          this.removed = true
        },
      }
    },
    head: { appendChild: (script) => scripts.push(script) },
  }
  const sdk = await import(`../src/checkout/sdk.js?test=${crypto.randomUUID()}`)
  return { sdk, scripts }
}

test('SDK V2 carrega uma vez e compartilha a instância entre Pix e cartão', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const primeiro = sdk.inicializarMercadoPago('TEST-public-unit')
  const segundo = sdk.inicializarMercadoPago('TEST-public-unit')
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, 'https://sdk.mercadopago.com/js/v2')
  assert.equal(scripts[0].async, true)
  let chamadas = 0
  globalThis.window.MercadoPago = class {
    constructor(key, options) {
      assert.equal(key, 'TEST-public-unit')
      assert.deepEqual(options, { locale: 'pt-BR' })
      chamadas++
    }
  }
  scripts[0].onload()
  assert.equal(await primeiro, await segundo)
  assert.equal(
    await sdk.inicializarMercadoPago('TEST-public-unit'),
    await primeiro
  )
  assert.equal(chamadas, 1)
})

test('falha no SDK remove o script e permite tentar novamente', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const falha = assert.rejects(
    sdk.inicializarMercadoPago('TEST-public-unit'),
    /Não foi possível carregar/
  )
  scripts[0].onerror()
  await falha
  assert.equal(scripts[0].removed, true)
  const nova = sdk.inicializarMercadoPago('TEST-public-unit')
  assert.equal(scripts.length, 2)
  globalThis.window.MercadoPago = class {}
  scripts[1].onload()
  assert.ok(await nova)
})

test('script sem MercadoPago V2 é tratado como falha', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const falha = assert.rejects(
    sdk.carregarMercadoPago(),
    /Não foi possível carregar/
  )
  scripts[0].onload()
  await falha
  assert.equal(scripts[0].removed, true)
})

test('Device ID usa o valor atual do SDK e descarta valores ausentes ou inválidos', async (t) => {
  const { sdk } = await ambiente(t)
  for (const id of [
    undefined, null, '', 123, {}, 'a'.repeat(257),
    'abc\n', 'abc\r\nX-Test: injetado', 'com espaço', 'acentuação',
  ]) {
    globalThis.window.MP_DEVICE_SESSION_ID = id
    assert.equal(sdk.identificarDispositivo(), undefined)
  }
  globalThis.window.MP_DEVICE_SESSION_ID = 'device-first-unit'
  assert.equal(sdk.identificarDispositivo(), 'device-first-unit')
  globalThis.window.MP_DEVICE_SESSION_ID = 'device-latest-unit'
  assert.equal(sdk.identificarDispositivo(), 'device-latest-unit')
})
