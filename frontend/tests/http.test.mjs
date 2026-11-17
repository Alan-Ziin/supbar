import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchJson } from '../src/http.js'

test('multipart preserva FormData e deixa o navegador definir o boundary', async (t) => {
  const body = new FormData()
  body.append(
    'arquivo',
    new Blob(['file-unit'], { type: 'image/png' }),
    'foto.png'
  )
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.body, body)
    assert.equal(options.headers['X-API-Key'], 'unit-owner')
    assert.equal('Content-Type' in options.headers, false)
    return { ok: true, json: async () => ({ id: 1 }) }
  })
  assert.deepEqual(
    await fetchJson('https://example.test/foto', {
      method: 'POST',
      headers: { 'X-API-Key': 'unit-owner' },
      body,
    }),
    { id: 1 }
  )
})

function disableAbortStatics(t, names = ['any', 'timeout']) {
  for (const name of names) {
    const original = Object.getOwnPropertyDescriptor(AbortSignal, name)
    Object.defineProperty(AbortSignal, name, {
      configurable: true,
      value: undefined,
    })
    t.after(() => Object.defineProperty(AbortSignal, name, original))
  }
}

function waitForAbort(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    else
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      })
  })
}

for (const missing of [['any'], ['timeout'], ['any', 'timeout']]) {
  test(`requisições funcionam sem AbortSignal.${missing.join(' e AbortSignal.')}`, async (t) => {
    disableAbortStatics(t, missing)
    const body = {
      uuid_client: 'cliente-teste',
      itens: [{ item_id: 4, quantidade: 2 }],
    }
    const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://example.test/pedido')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers['Content-Type'], 'application/json')
      assert.deepEqual(JSON.parse(options.body), body)
      assert.ok(options.signal instanceof AbortSignal)
      return { ok: true, json: async () => ({ pedido_id: 7 }) }
    })
    assert.deepEqual(
      await fetchJson('https://example.test/pedido', { method: 'POST', body }),
      { pedido_id: 7 }
    )
    assert.equal(fetch.mock.callCount(), 1)
  })
}

test('cancelamento do chamador chega à requisição sem as APIs estáticas', async (t) => {
  disableAbortStatics(t)
  const caller = new AbortController()
  t.mock.method(globalThis, 'fetch', (_, { signal }) => waitForAbort(signal))
  const pending = fetchJson('https://example.test/cardapio', {
    signal: caller.signal,
  })
  const reason = new DOMException('A tela foi fechada.', 'AbortError')
  caller.abort(reason)
  await assert.rejects(pending, (error) => error === reason)
})

test('um sinal já cancelado impede o envio, inclusive sem AbortSignal.reason', async (t) => {
  disableAbortStatics(t)
  const caller = new AbortController()
  caller.abort()
  Object.defineProperty(caller.signal, 'reason', { value: undefined })
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Uma requisição cancelada não deve ser enviada.')
  })
  await assert.rejects(
    fetchJson('https://example.test/cardapio', { signal: caller.signal }),
    (error) => error.name === 'AbortError'
  )
  assert.equal(fetch.mock.callCount(), 0)
})

test('o limite de tempo cancela a conexão sem AbortSignal.timeout ou any', async (t) => {
  disableAbortStatics(t)
  const fetch = t.mock.method(globalThis, 'fetch', (_, { signal }) =>
    waitForAbort(signal)
  )
  await assert.rejects(
    fetchJson('https://example.test/cardapio', { timeoutMs: 5 }),
    (error) =>
      error.cause?.name === 'TimeoutError' && /conexão/.test(error.message)
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('o limite de tempo também cobre a leitura do corpo da resposta', async (t) => {
  disableAbortStatics(t)
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => ({
    ok: true,
    json: () => waitForAbort(signal),
  }))
  await assert.rejects(
    fetchJson('https://example.test/cardapio', { timeoutMs: 5 }),
    (error) => error.cause?.name === 'TimeoutError'
  )
})

for (const outcome of [
  'sucesso',
  'erro HTTP',
  'JSON inválido',
  'falha de rede',
]) {
  test(`timer e listener são liberados após ${outcome}`, async (t) => {
    disableAbortStatics(t)
    const caller = new AbortController()
    const added = t.mock.method(caller.signal, 'addEventListener')
    const removed = t.mock.method(caller.signal, 'removeEventListener')
    const scheduled = t.mock.method(globalThis, 'setTimeout')
    const cleared = t.mock.method(globalThis, 'clearTimeout')
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      if (outcome === 'falha de rede') throw new TypeError('Offline')
      return {
        ok: outcome !== 'erro HTTP',
        status: outcome === 'erro HTTP' ? 422 : 200,
        json: async () => {
          if (outcome === 'JSON inválido') throw new SyntaxError('Invalid JSON')
          return outcome === 'erro HTTP' ? { detail: 'Item indisponível.' } : []
        },
      }
    })
    const pending = fetchJson('https://example.test/cardapio', {
      signal: caller.signal,
    })
    if (outcome === 'sucesso') assert.deepEqual(await pending, [])
    else if (outcome === 'erro HTTP') {
      await assert.rejects(
        pending,
        (error) =>
          error.status === 422 && error.message === 'Item indisponível.'
      )
    } else if (outcome === 'JSON inválido')
      await assert.rejects(pending, /ler a resposta/)
    else await assert.rejects(pending, /conexão/)

    assert.equal(fetch.mock.callCount(), 1)
    assert.equal(scheduled.mock.calls[0].arguments[1], 45000)
    assert.equal(cleared.mock.callCount(), 1)
    assert.equal(
      cleared.mock.calls[0].arguments[0],
      scheduled.mock.calls[0].result
    )
    assert.equal(added.mock.callCount(), 1)
    assert.equal(removed.mock.callCount(), 1)
    assert.equal(
      removed.mock.calls[0].arguments[1],
      added.mock.calls[0].arguments[1]
    )
  })
}
