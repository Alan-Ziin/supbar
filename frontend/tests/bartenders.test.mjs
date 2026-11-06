import test from 'node:test'
import assert from 'node:assert/strict'
import { createMockBartenderService } from './fixtures/mockBartenders.js'
import {
  publicBartender,
  splitCreatedBartender,
} from '../src/staff/contracts.js'

const service = () => createMockBartenderService({ delayMs: 0 })
const names = { nome: ' Ana ', sobrenome: ' D’Ávila ' }

function assertMockPassword(password) {
  assert.equal(typeof password, 'string')
  assert.equal(password.length, 8)
  assert.match(password, /[A-Z]/)
  assert.match(password, /[a-z]/)
  assert.match(password, /[0-9]/)
  assert.match(password, /[^A-Za-z0-9]/)
}

async function createAccount(api) {
  return splitCreatedBartender(await api.create(names))
}

test('criação usa o contrato dados da conta e senha_inicial, sem expor o segredo na conta pública', async () => {
  const api = service()
  const response = await api.create({ nome: 'Joao', sobrenome: 'Silva' })
  assert.equal(typeof response.senha_inicial, 'string')
  assertMockPassword(response.senha_inicial)
  assert.equal(Number.isInteger(response.id), true)
  assert.equal('bartender' in response || 'credencial' in response, false)
  const separated = splitCreatedBartender(response)
  assert.equal(separated.credencial.senha, response.senha_inicial)
  assert.equal('senha_inicial' in separated.bartender, false)
  assert.equal('senha_inicial' in publicBartender(response), false)
})

test('criação e redefinição simuladas usam 8 caracteres com maiúscula, minúscula, número e símbolo', async () => {
  const api = service()
  for (let index = 0; index < 6; index += 1) {
    const created = await createAccount(api)
    assertMockPassword(created.credencial.senha)
    const reset = splitCreatedBartender(
      await api.resetPassword(created.bartender.id)
    )
    assertMockPassword(reset.credencial.senha)
    assert.notEqual(reset.credencial.senha, created.credencial.senha)
  }
})

test('credencial inicial ausente é tratada sem inventar ou recuperar uma senha', () => {
  assert.throws(
    () => splitCreatedBartender({ id: 1, login: 'joao.silva.1' }),
    /não trouxe a senha inicial/
  )
  assert.throws(
    () => splitCreatedBartender({ id: 1, senha_inicial: 'Ex7!mP2a' }),
    /dados completos/
  )
})

test('operações simuladas não chamam a API', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('O adaptador simulado não deve usar a rede.')
  })
  const api = service()
  const created = await createAccount(api)
  await api.setActive(created.bartender.id, false)
  await api.setActive(created.bartender.id, true)
  const reset = splitCreatedBartender(
    await api.resetPassword(created.bartender.id)
  )
  await api.login({
    login: reset.credencial.login,
    senha: reset.credencial.senha,
  })
  await api.list()
  assert.equal(fetch.mock.callCount(), 0)
})

test('nomes repetidos possuem IDs e logins únicos, sem credenciais na listagem', async () => {
  const api = service()
  const accounts = await api.list()
  const repeated = accounts.filter(
    (account) => account.nome === 'Lucas' && account.sobrenome === 'Almeida'
  )
  assert.equal(repeated.length, 2)
  assert.notEqual(repeated[0].login, repeated[1].login)
  assert.equal(
    new Set(accounts.map((account) => account.id)).size,
    accounts.length
  )
  assert.equal(
    new Set(accounts.map((account) => account.login)).size,
    accounts.length
  )
  assert.equal(/senha|digest|credencial/i.test(JSON.stringify(accounts)), false)
})

test('criação recebe apenas nomes e devolve uma credencial separada da conta pública', async () => {
  const api = service()
  const result = await createAccount(api)
  assert.equal(result.bartender.nome, 'Ana')
  assert.equal(result.bartender.sobrenome, 'D’Ávila')
  assert.equal(result.bartender.ativo, true)
  assert.equal(result.credencial.login, result.bartender.login)
  assertMockPassword(result.credencial.senha)
  assert.equal(
    'senha' in result.bartender || 'credencial' in result.bartender,
    false
  )
  const account = (await api.list()).find(
    (item) => item.id === result.bartender.id
  )
  assert.deepEqual(account, result.bartender)
  assert.equal(JSON.stringify(account).includes(result.credencial.senha), false)
})

test('pessoas criadas com o mesmo nome recebem logins diferentes, inclusive em paralelo', async () => {
  const api = service()
  const results = await Promise.all([
    createAccount(api),
    createAccount(api),
    createAccount(api),
  ])
  assert.equal(new Set(results.map((item) => item.bartender.login)).size, 3)
  assert.equal(new Set(results.map((item) => item.bartender.id)).size, 3)
})

test('nomes incompletos ou longos são rejeitados sem criar contas', async () => {
  const api = service()
  const count = (await api.list()).length
  await assert.rejects(
    api.create({ nome: ' ', sobrenome: 'Silva' }),
    /nome e o sobrenome/
  )
  await assert.rejects(
    api.create({ nome: 'Ana', sobrenome: '' }),
    /nome e o sobrenome/
  )
  await assert.rejects(
    api.create({ nome: 'a'.repeat(81), sobrenome: 'Silva' }),
    /80 caracteres/
  )
  await assert.rejects(
    api.create({ nome: 'Ana', sobrenome: 'a'.repeat(101) }),
    /100 caracteres/
  )
  assert.equal((await api.list()).length, count)
})

test('desativar bloqueia o login e reativar preserva identificador e senha', async () => {
  const api = service()
  const created = await createAccount(api)
  const auth = {
    login: created.credencial.login,
    senha: created.credencial.senha,
  }
  assert.equal((await api.login(auth)).bartender.id, created.bartender.id)
  const inactive = await api.setActive(created.bartender.id, false)
  assert.equal(inactive.ativo, false)
  await assert.rejects(api.login(auth), /incorretos, ou conta desativada/)
  const active = await api.setActive(created.bartender.id, true)
  assert.equal(active.login, created.credencial.login)
  assert.equal((await api.login(auth)).bartender.id, created.bartender.id)
})

test('redefinir invalida a senha anterior, mantendo o identificador único', async () => {
  const api = service()
  const created = await createAccount(api)
  const reset = splitCreatedBartender(
    await api.resetPassword(created.bartender.id)
  )
  assert.equal(reset.credencial.login, created.credencial.login)
  assert.notEqual(reset.credencial.senha, created.credencial.senha)
  await assert.rejects(
    api.login({
      login: created.credencial.login,
      senha: created.credencial.senha,
    })
  )
  const auth = await api.login({
    login: reset.credencial.login,
    senha: reset.credencial.senha,
  })
  assert.equal(auth.bartender.id, created.bartender.id)
  assert.equal(/senha|digest|credencial/i.test(JSON.stringify(auth)), false)
})

test('redefinir uma conta inativa não a reativa', async () => {
  const api = service()
  const inactive = (await api.list()).find((account) => !account.ativo)
  const reset = splitCreatedBartender(await api.resetPassword(inactive.id))
  assert.equal(reset.bartender.ativo, false)
  await assert.rejects(
    api.login({
      login: reset.credencial.login,
      senha: reset.credencial.senha,
    })
  )
})

test('login identifica pelo login único e não aceita o nome como credencial', async () => {
  const api = service()
  const created = await createAccount(api)
  await assert.rejects(
    api.login({ login: 'Ana D’Ávila', senha: created.credencial.senha })
  )
  await assert.rejects(
    api.login({ login: created.credencial.login, senha: 'Er9!ad2a' })
  )
  assert.equal(
    (
      await api.login({
        login: ` ${created.credencial.login.toUpperCase()} `,
        senha: created.credencial.senha,
      })
    ).bartender.id,
    created.bartender.id
  )
})

test('respostas públicas são cópias e não permitem alterar o estado interno', async () => {
  const api = service()
  const first = (await api.list())[0]
  const original = { ...first }
  first.login = 'alterado'
  first.ativo = false
  assert.deepEqual(
    (await api.list()).find((item) => item.id === first.id),
    original
  )
  await assert.rejects(api.setActive(first.id, 'false'), /inválida/)
  await assert.rejects(api.resetPassword('inexistente'), /não encontrada/)
})
