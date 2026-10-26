import test from 'node:test'
import assert from 'node:assert/strict'
import { createOwnerBartendersApi } from '../src/staff/ownerApi.js'
import { createBartenderApi } from '../src/staff/bartenderApi.js'
import {
  BARTENDER_SESSION_KEY,
  readBartenderSession,
  saveBartenderSession,
} from '../src/staff/bartenderSession.js'
import { fetchJson } from '../src/http.js'

const baseUrl = 'https://supbar.onrender.com'
const account = {
  id: 12,
  login: 'joao.silva.12',
  nome: 'Joao',
  sobrenome: 'Silva',
  ativo: true,
  criado_em: '2026-10-25T12:00:00Z',
}
const response = {
  access_token: 'token-ficticio',
  token_type: 'bearer',
  expires_in: 28800,
  bartender: account,
}
function storage() {
  const values = new Map([['chave_bar', 'chave-legada']])
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
}
const unauthorized = () =>
  Object.assign(new Error('Sessão inválida'), { status: 401 })

test('dono envia X-API-Key e os contratos exatos, sem prefixo /api', async () => {
  const calls = []
  const credential = { ...account, senha_inicial: 'Ex7!mP2a' }
  const api = createOwnerBartendersApi({
    baseUrl,
    ownerKey: 'chave-ficticia',
    request: async (url, options) => {
      calls.push({ url, ...options })
      return options.method ? credential : [credential]
    },
  })
  assert.deepEqual(await api.list(), [account])
  assert.deepEqual(
    await api.create({ nome: ' Joao ', sobrenome: ' Silva ' }),
    credential
  )
  assert.deepEqual(await api.setActive(12, false), account)
  assert.deepEqual(await api.resetPassword(12), credential)
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      '/dono/bartenders',
      '/dono/bartenders',
      '/dono/bartenders/12/status',
      '/dono/bartenders/12/redefinir-senha',
    ].map((path) => baseUrl + path)
  )
  for (const call of calls) {
    assert.deepEqual(call.headers, { 'X-API-Key': 'chave-ficticia' })
    assert.equal(call.cache, 'no-store')
  }
  assert.deepEqual(calls[1].body, { nome: 'Joao', sobrenome: 'Silva' })
  assert.deepEqual(calls[2].body, { ativo: false })
  assert.equal('body' in calls[3], false)
})

test('401 do dono retorna ao seu login sem tocar na sessão do bartender', async () => {
  let invalidations = 0
  const api = createOwnerBartendersApi({
    baseUrl,
    ownerKey: 'invalida',
    onUnauthorized: () => invalidations++,
    request: async () => {
      throw unauthorized()
    },
  })
  await assert.rejects(api.list(), { status: 401 })
  assert.equal(invalidations, 1)
})

test('storage guarda somente token e validade, separado da chave legada', () => {
  const data = storage()
  saveBartenderSession(
    { ...response, senha: 'Ex7!mP2a', senha_inicial: 'Br4@vO8z' },
    data,
    1000
  )
  assert.deepEqual(JSON.parse(data.getItem(BARTENDER_SESSION_KEY)), {
    access_token: 'token-ficticio',
    expires_at: 28801000,
  })
  assert.equal(data.getItem('chave_bar'), 'chave-legada')
  assert.equal(
    readBartenderSession(data, 2000).access_token,
    response.access_token
  )
  assert.equal(readBartenderSession(data, 28801000), null)
  assert.equal(data.getItem(BARTENDER_SESSION_KEY), null)
  assert.equal(data.getItem('chave_bar'), 'chave-legada')
})

test('sessão corrompida é descartada; resposta de login inválida não é aceita', () => {
  const data = storage()
  for (const value of ['{', '{}', '{"access_token":"x","expires_at":null}']) {
    data.setItem(BARTENDER_SESSION_KEY, value)
    assert.equal(readBartenderSession(data), null)
    assert.equal(data.getItem(BARTENDER_SESSION_KEY), null)
  }
  for (const invalid of [
    {},
    { ...response, expires_in: -1 },
    { ...response, token_type: 'basic' },
  ]) {
    assert.throws(() => saveBartenderSession(invalid, data), /sessão válida/)
  }
})

test('login sem Bearer salva sessão e /me e bar usam exclusivamente Bearer', async () => {
  const data = storage()
  const calls = []
  const api = createBartenderApi({
    baseUrl,
    storage: data,
    request: async (url, options) => {
      calls.push({ url, ...options })
      return url.endsWith('/login')
        ? response
        : { ...account, senha_inicial: 'nao-expor' }
    },
  })
  assert.deepEqual(
    await api.login({ login: ' joao.silva.12 ', senha: 'Ex7!mP2a' }),
    { bartender: account }
  )
  assert.deepEqual(calls[0].body, { login: account.login, senha: 'Ex7!mP2a' })
  assert.equal(calls[0].headers, undefined)
  assert.deepEqual(await api.me(), account)
  await api.request('/pedidos')
  await api.request('/retirada/codigo', { method: 'POST' })
  for (const call of calls.slice(1))
    assert.deepEqual(call.headers, { Authorization: 'Bearer token-ficticio' })
  assert.equal(calls[3].body, undefined)
  assert.equal(
    JSON.stringify(readBartenderSession(data)).includes('Ex7!mP2a'),
    false
  )
})

test('401 em chamada do bar limpa token e avisa o componente sem remover chave_bar', async () => {
  const data = storage()
  saveBartenderSession(response, data)
  let invalidations = 0
  const api = createBartenderApi({
    baseUrl,
    storage: data,
    onUnauthorized: () => invalidations++,
    request: async () => {
      throw unauthorized()
    },
  })
  await assert.rejects(api.request('/retirada/codigo'), { status: 401 })
  assert.equal(readBartenderSession(data), null)
  assert.equal(data.getItem('chave_bar'), 'chave-legada')
  assert.equal(invalidations, 1)
})

test('resposta 401 antiga não apaga um token novo', async () => {
  const data = storage()
  saveBartenderSession(response, data)
  let invalidations = 0
  const api = createBartenderApi({
    baseUrl,
    storage: data,
    onUnauthorized: () => invalidations++,
    request: async () => {
      saveBartenderSession({ ...response, access_token: 'token-novo' }, data)
      throw unauthorized()
    },
  })
  await assert.rejects(api.me(), { status: 401 })
  assert.equal(readBartenderSession(data).access_token, 'token-novo')
  assert.equal(invalidations, 0)
})

test('sem sessão válida não envia chamadas autenticadas', async () => {
  const data = storage()
  let calls = 0,
    invalidations = 0
  const api = createBartenderApi({
    baseUrl,
    storage: data,
    onUnauthorized: () => invalidations++,
    request: async () => calls++,
  })
  await assert.rejects(api.me(), { status: 401 })
  assert.equal(calls, 0)
  assert.equal(invalidations, 1)
})

for (const failure of [null, unauthorized(), new Error('offline')]) {
  test(`logout limpa localmente e envia Bearer sem corpo: ${failure?.message || 'sucesso'}`, async () => {
    const data = storage()
    saveBartenderSession(response, data)
    const api = createBartenderApi({
      baseUrl,
      storage: data,
      request: async (url, options) => {
        assert.equal(readBartenderSession(data), null)
        assert.equal(url, `${baseUrl}/bartenders/logout`)
        assert.equal(options.method, 'POST')
        assert.deepEqual(options.headers, {
          Authorization: 'Bearer token-ficticio',
        })
        assert.equal(options.body, undefined)
        if (failure) throw failure
        return { ok: true }
      },
    })
    if (failure && failure.status !== 401)
      await assert.rejects(api.logout(), /offline/)
    else await api.logout()
    assert.equal(readBartenderSession(data), null)
    assert.equal(data.getItem('chave_bar'), 'chave-legada')
  })
}

test('HTTP preserva headers autenticados e não inventa corpo para POST sem corpo', async (t) => {
  const mocked = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, `${baseUrl}/dono/bartenders/12/redefinir-senha`)
    assert.deepEqual(options.headers, { 'X-API-Key': 'chave-ficticia' })
    assert.equal('body' in options, false)
    assert.equal(options.cache, 'no-store')
    return new Response(
      JSON.stringify({ ...account, senha_inicial: 'Ex7!mP2a' })
    )
  })
  const data = await fetchJson(
    `${baseUrl}/dono/bartenders/12/redefinir-senha`,
    {
      method: 'POST',
      headers: { 'X-API-Key': 'chave-ficticia' },
      cache: 'no-store',
    }
  )
  assert.equal(data.senha_inicial, 'Ex7!mP2a')
  assert.equal(mocked.mock.callCount(), 1)
})
