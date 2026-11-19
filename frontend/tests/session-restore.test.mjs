import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createOwnerSessionApi,
  OWNER_SESSION_KEY,
} from '../src/staff/ownerSession.js'
import {
  authStorage,
  readSession,
  saveSession,
} from '../src/staff/sessionStore.js'
import { createBartenderApi } from '../src/staff/bartenderApi.js'
import {
  BARTENDER_SESSION_KEY,
  readBartenderSession,
  saveBartenderSession,
} from '../src/staff/bartenderSession.js'

const baseUrl = 'https://supbar.onrender.com'
const response = {
  access_token: 'opaque-unit-token',
  token_type: 'bearer',
  expires_in: 28800,
}
const unauthorized = () =>
  Object.assign(new Error('Sessão inválida'), { status: 401 })
function storage() {
  const values = new Map([
    ['uuid_cliente', 'cliente-unidade'],
    ['chave_bar', 'chave-legada'],
  ])
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
}
function browserStores(local, session, run) {
  const oldLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const oldSession = Object.getOwnPropertyDescriptor(
    globalThis,
    'sessionStorage'
  )
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: local,
  })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: session,
  })
  try {
    return run()
  } finally {
    if (oldLocal) Object.defineProperty(globalThis, 'localStorage', oldLocal)
    else delete globalThis.localStorage
    if (oldSession)
      Object.defineProperty(globalThis, 'sessionStorage', oldSession)
    else delete globalThis.sessionStorage
  }
}

test('dono usa chave somente na entrada e persiste apenas token e validade', async () => {
  const data = storage(),
    calls = []
  const api = createOwnerSessionApi({
    baseUrl,
    storage: data,
    request: async (url, options) => {
      calls.push({ url, ...options })
      return url.endsWith('/sessoes')
        ? { ...response, chave: 'owner-secret', senha: 'não-salvar' }
        : { ok: true }
    },
  })
  await api.login(' owner-secret ')
  assert.deepEqual(calls[0].headers, { 'X-API-Key': 'owner-secret' })
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].body, undefined)
  assert.deepEqual(
    Object.keys(JSON.parse(data.getItem(OWNER_SESSION_KEY))).sort(),
    ['access_token', 'expires_at']
  )
  assert.doesNotMatch(
    data.getItem(OWNER_SESSION_KEY),
    /owner-secret|não-salvar/
  )
  await api.verify()
  await api.request(`${baseUrl}/dono/cardapio`, {
    method: 'POST',
    body: { nome: 'Água' },
  })
  for (const call of calls.slice(1)) {
    assert.deepEqual(call.headers, {
      Authorization: `Bearer ${response.access_token}`,
    })
    assert.equal(call.cache, 'no-store')
  }
  const restored = createOwnerSessionApi({
    baseUrl,
    storage: data,
    request: async (url, options) => {
      assert.equal(url, `${baseUrl}/dono/verificar`)
      assert.equal(
        options.headers.Authorization,
        `Bearer ${response.access_token}`
      )
      return { ok: true }
    },
  })
  assert.equal(restored.hasSession(), true)
  await restored.verify()
})

test('falha de rede e erro 503 preservam dono e bartender para retomada', async () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data)
  saveBartenderSession(response, data)
  for (const failure of [
    new Error('offline'),
    Object.assign(new Error('temporário'), { status: 503 }),
  ]) {
    const owner = createOwnerSessionApi({
      baseUrl,
      storage: data,
      request: async () => {
        throw failure
      },
      onUnauthorized: () => assert.fail('Não deve deslogar'),
    })
    const staff = createBartenderApi({
      baseUrl,
      storage: data,
      request: async () => {
        throw failure
      },
      onUnauthorized: () => assert.fail('Não deve deslogar'),
    })
    await assert.rejects(owner.verify())
    await assert.rejects(staff.me())
    assert.equal(owner.hasSession(), true)
    assert.equal(staff.hasSession(), true)
  }
})

test('401 do dono encerra só a sessão do dono e preserva cliente e bartender', async () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data)
  saveBartenderSession(response, data)
  let invalidations = 0
  const owner = createOwnerSessionApi({
    baseUrl,
    storage: data,
    request: async () => {
      throw unauthorized()
    },
    onUnauthorized: () => invalidations++,
  })
  await assert.rejects(owner.verify(), { status: 401 })
  assert.equal(owner.hasSession(), false)
  assert.equal(readBartenderSession(data).access_token, response.access_token)
  assert.equal(data.getItem('uuid_cliente'), 'cliente-unidade')
  assert.equal(data.getItem('chave_bar'), 'chave-legada')
  assert.equal(invalidations, 1)
})

test('resposta 401 antiga não apaga uma sessão nova do dono', async () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data)
  const owner = createOwnerSessionApi({
    baseUrl,
    storage: data,
    onUnauthorized: () => assert.fail('Sessão nova preservada'),
    request: async () => {
      saveSession(
        OWNER_SESSION_KEY,
        { ...response, access_token: 'new-unit-token' },
        data
      )
      throw unauthorized()
    },
  })
  await assert.rejects(owner.verify())
  assert.equal(owner.session().access_token, 'new-unit-token')
})

test('logout apaga o token local antes da rede mesmo quando o servidor falha', async () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data)
  saveBartenderSession(response, data)
  const owner = createOwnerSessionApi({
    baseUrl,
    storage: data,
    request: async (url, options) => {
      assert.equal(data.getItem(OWNER_SESSION_KEY), null)
      assert.equal(url, `${baseUrl}/dono/sessoes/sair`)
      assert.equal(
        options.headers.Authorization,
        `Bearer ${response.access_token}`
      )
      assert.equal(options.body, undefined)
      throw new Error('offline')
    },
  })
  await assert.rejects(owner.logout(), /offline/)
  assert.equal(owner.hasSession(), false)
  assert.notEqual(readBartenderSession(data), null)
})

test('sessão expirada é removida e recarga não renova as oito horas', () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data, 1000)
  assert.equal(readSession(OWNER_SESSION_KEY, data, 2000).expires_at, 28801000)
  assert.equal(readSession(OWNER_SESSION_KEY, data, 3000).expires_at, 28801000)
  assert.equal(readSession(OWNER_SESSION_KEY, data, 28801000), null)
  assert.equal(data.getItem(OWNER_SESSION_KEY), null)
})

test('sessão antiga por aba migra só token e validade, sem aumentar o prazo', () => {
  const local = storage(),
    session = storage(),
    expires = Date.now() + 60000
  session.setItem(
    BARTENDER_SESSION_KEY,
    JSON.stringify({
      access_token: 'legacy-unit-token',
      expires_at: expires,
      senha: 'não-migrar',
    })
  )
  browserStores(local, session, () => {
    assert.deepEqual(readBartenderSession(), {
      access_token: 'legacy-unit-token',
      expires_at: expires,
    })
    assert.equal(session.getItem(BARTENDER_SESSION_KEY), null)
    assert.deepEqual(JSON.parse(local.getItem(BARTENDER_SESSION_KEY)), {
      access_token: 'legacy-unit-token',
      expires_at: expires,
    })
  })
})

test('armazenamento persistente indisponível usa a aba e depois memória', () => {
  const blocked = {
    getItem() {
      throw new Error('blocked')
    },
    setItem() {
      throw new Error('blocked')
    },
    removeItem() {
      throw new Error('blocked')
    },
  }
  const session = storage()
  browserStores(blocked, session, () => {
    saveSession(OWNER_SESSION_KEY, response)
    assert.equal(
      readSession(OWNER_SESSION_KEY).access_token,
      response.access_token
    )
    assert.notEqual(session.getItem(OWNER_SESSION_KEY), null)
    authStorage.removeItem(OWNER_SESSION_KEY)
  })
  browserStores(blocked, blocked, () => {
    saveSession(OWNER_SESSION_KEY, response)
    assert.equal(
      readSession(OWNER_SESSION_KEY).access_token,
      response.access_token
    )
    authStorage.removeItem(OWNER_SESSION_KEY)
    assert.equal(readSession(OWNER_SESSION_KEY), null)
  })
})

test('token de dono não é enviado para outro serviço', async () => {
  const data = storage()
  saveSession(OWNER_SESSION_KEY, response, data)
  const api = createOwnerSessionApi({
    baseUrl,
    storage: data,
    request: async () => assert.fail('Não deve chamar a rede'),
  })
  await assert.rejects(
    api.request('https://other.example/dono/cardapio'),
    /Destino inválido/
  )
})

test('quota cheia não mantém token local antigo sobre a sessão nova da aba', () => {
  const local = storage(),
    session = storage()
  local.setItem(
    OWNER_SESSION_KEY,
    JSON.stringify({
      access_token: 'old-unit-token',
      expires_at: Date.now() + 60000,
    })
  )
  const full = {
    ...local,
    setItem() {
      throw new Error('quota')
    },
  }
  browserStores(full, session, () => {
    saveSession(OWNER_SESSION_KEY, response)
    assert.equal(local.getItem(OWNER_SESSION_KEY), null)
    assert.equal(
      readSession(OWNER_SESSION_KEY).access_token,
      response.access_token
    )
    authStorage.removeItem(OWNER_SESSION_KEY)
  })
})
