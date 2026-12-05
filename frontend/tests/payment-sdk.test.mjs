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
        attributes: {},
        dataset: {},
        listeners: { load: new Set(), error: new Set() },
        setAttribute(name, value) {
          this.attributes[name] = value
        },
        addEventListener(name, callback) {
          this.listeners[name].add(callback)
        },
        removeEventListener(name, callback) {
          this.listeners[name].delete(callback)
        },
        emitir(name) {
          this[`on${name}`]?.()
          for (const callback of [...this.listeners[name]]) callback()
        },
        remove() {
          this.removed = true
        },
      }
    },
    head: { appendChild: (script) => scripts.push(script) },
    querySelectorAll: () => scripts.filter((script) => !script.removed),
    querySelector: () => scripts.find((script) => !script.removed) || null,
  }
  const sdk = await import(`../src/checkout/sdk.js?test=${crypto.randomUUID()}`)
  return { sdk, scripts }
}

test('pacote oficial mantém recuperação e compartilha o SDK entre Pix e cartão', async (t) => {
  const { sdk, scripts } = await ambiente(t)

  await t.test('script oficial sem MercadoPago V2 é tratado como falha', async () => {
    const falha = assert.rejects(
      sdk.carregarMercadoPago(),
      /Não foi possível carregar/
    )
    assert.equal(scripts.length, 1)
    assert.equal(scripts[0].src, 'https://sdk.mercadopago.com/js/v2')
    scripts[0].emitir('load')
    await falha
    assert.equal(scripts[0].removed, true)
  })

  await t.test('falha ao recarregar remove o script e permite nova tentativa', async () => {
    const falha = assert.rejects(
      sdk.inicializarMercadoPago('TEST-public-unit'),
      /Não foi possível carregar/
    )
    assert.equal(scripts.length, 2)
    scripts[1].emitir('error')
    await falha
    assert.equal(scripts[1].removed, true)
  })

  await t.test('SDK lento termina em vinte segundos e permite tentar novamente', async (subteste) => {
    subteste.mock.timers.enable({ apis: ['setTimeout'] })
    const falha = assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
    const script = scripts.at(-1)
    subteste.mock.timers.tick(20000)
    await falha
    assert.equal(script.removed, true)
    script.emitir('load') // Um evento tardio não altera o resultado já encerrado.
  })

  await t.test('erro ao inserir o SDK não deixa uma Promise rejeitada em cache', async (subteste) => {
    subteste.mock.method(globalThis.document.head, 'appendChild', () => {
      throw new Error('Inserção bloqueada')
    })
    await assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
  })

  await t.test('SDK recuperado carrega uma vez e compartilha a instância', async () => {
    const quantidadeAnterior = scripts.length
    const primeiro = sdk.inicializarMercadoPago('TEST-public-unit')
    const segundo = sdk.inicializarMercadoPago('TEST-public-unit')
    const script = scripts.at(-1)
    assert.equal(scripts.length, quantidadeAnterior + 1)
    assert.equal(script.src, 'https://sdk.mercadopago.com/js/v2')
    assert.equal(script.async, true)
    let chamadas = 0
    globalThis.window.MercadoPago = class {
      constructor(key, options) {
        assert.equal(key, 'TEST-public-unit')
        assert.deepEqual(options, { locale: 'pt-BR' })
        chamadas++
      }
    }
    script.emitir('load')
    assert.equal(await primeiro, await segundo)
    assert.equal(
      await sdk.inicializarMercadoPago('TEST-public-unit'),
      await primeiro
    )
    assert.equal(chamadas, 1)
  })
})

function scriptDoHtml() {
  const script = document.createElement('script')
  script.src = 'https://sdk.mercadopago.com/js/v2'
  document.head.appendChild(script)
  return script
}

test('SDK do HTML já carregado é reutilizado com uma única instância', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const script = scriptDoHtml()
  script.dataset.estado = 'pronto'
  let chamadas = 0
  globalThis.window.MercadoPago = class { constructor() { chamadas++ } }
  const primeira = await sdk.inicializarMercadoPago('TEST-public-unit')
  assert.equal(await sdk.inicializarMercadoPago('TEST-public-unit'), primeira)
  assert.equal(chamadas, 1)
  assert.equal(scripts.length, 1)
})

test('SDK do HTML em andamento compartilha a espera sem inserir outra tag', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const script = scriptDoHtml()
  const primeira = sdk.carregarMercadoPago()
  assert.equal(sdk.carregarMercadoPago(), primeira)
  assert.equal(scripts.length, 1)
  assert.equal(script.listeners.load.size, 1)
  assert.equal(script.listeners.error.size, 1)
  globalThis.window.MercadoPago = class {}
  script.dataset.estado = 'pronto'
  script.emitir('load')
  assert.equal(await primeira, globalThis.window.MercadoPago)
  assert.equal(script.listeners.load.size, 0)
  assert.equal(script.listeners.error.size, 0)
})

test('falha do SDK antes do React é reconhecida e permite recuperação', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const script = scriptDoHtml()
  script.dataset.estado = 'falhou'
  await assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
  assert.equal(script.removed, true)
  const recuperada = sdk.carregarMercadoPago()
  assert.equal(scripts.length, 2)
  globalThis.window.MercadoPago = class {}
  scripts[1].emitir('load')
  assert.equal(await recuperada, globalThis.window.MercadoPago)
})

test('HTML carregado sem construtor não aguarda um evento que já terminou', async (t) => {
  const { sdk } = await ambiente(t)
  const script = scriptDoHtml()
  script.dataset.estado = 'pronto'
  await assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
  assert.equal(script.removed, true)
})

test('erro e timeout do SDK do HTML removem os listeners e liberam nova tentativa', async (t) => {
  const { sdk } = await ambiente(t)
  let script = scriptDoHtml()
  const falha = assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
  script.emitir('error')
  await falha
  assert.equal(script.removed, true)
  assert.equal(script.listeners.load.size, 0)
  assert.equal(script.listeners.error.size, 0)

  t.mock.timers.enable({ apis: ['setTimeout'] })
  script = scriptDoHtml()
  const prazo = assert.rejects(sdk.carregarMercadoPago(), /Não foi possível carregar/)
  t.mock.timers.tick(20000)
  await prazo
  assert.equal(script.removed, true)
  assert.equal(script.listeners.load.size, 0)
  assert.equal(script.listeners.error.size, 0)
})

test('Device ID usa o valor global atual e descarta valores ausentes ou inválidos', async (t) => {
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

test('identificador já disponível é reaproveitado sem carregar outro coletor', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  globalThis.window.MP_DEVICE_SESSION_ID = 'device-existing-unit'
  assert.equal(await sdk.prepararDispositivo(), 'device-existing-unit')
  assert.equal(scripts.length, 0)
})

test('SDK sem variável global usa um só coletor e aguarda o ID depois do onload', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  globalThis.window.MercadoPago = class {}
  const primeiro = sdk.prepararDispositivo()
  const segundo = sdk.prepararDispositivo()
  assert.equal(primeiro, segundo)
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, 'https://www.mercadopago.com/v2/security.js')
  assert.equal(scripts[0].attributes.view, 'checkout')
  let terminou = false
  primeiro.then(() => { terminou = true })
  scripts[0].onload()
  t.mock.timers.tick(100)
  await Promise.resolve()
  assert.equal(terminou, false)
  globalThis.window.MP_DEVICE_SESSION_ID = 'device-after-load-unit'
  t.mock.timers.tick(50)
  assert.equal(await primeiro, 'device-after-load-unit')
  assert.equal(await segundo, 'device-after-load-unit')
  assert.equal(scripts[0].onload, null)
  assert.equal(scripts[0].onerror, null)
})

test('coletor bloqueado não impede pagamento e permite nova coleta posterior', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  const primeira = sdk.prepararDispositivo()
  scripts[0].onerror()
  assert.equal(await primeira, undefined)
  assert.equal(scripts[0].removed, true)
  const segunda = sdk.prepararDispositivo()
  assert.equal(scripts.length, 2)
  globalThis.window.MP_DEVICE_SESSION_ID = 'device-recovered-unit'
  scripts[1].onload()
  assert.equal(await segunda, 'device-recovered-unit')
})

test('coleta lenta termina após oito segundos e libera timers e script', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const resultado = sdk.prepararDispositivo()
  t.mock.timers.tick(8000)
  assert.equal(await resultado, undefined)
  assert.equal(scripts[0].removed, true)
  assert.equal(scripts[0].onload, null)
  assert.equal(scripts[0].onerror, null)
})

test('falha ao inserir o script termina a coleta sem rejeição não tratada', async (t) => {
  const { sdk, scripts } = await ambiente(t)
  t.mock.method(globalThis.document.head, 'appendChild', () => {
    throw new Error('Inserção bloqueada')
  })
  assert.equal(await sdk.prepararDispositivo(), undefined)
  assert.equal(scripts.length, 0)
})
