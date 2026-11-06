import { publicBartender as publicAccount } from '../../src/staff/contracts.js'

// Adaptador exclusivamente simulado. Não faz chamadas à API nem altera o bar.
// Estas senhas são fixtures públicas, não um gerador de senhas de produção.
const PASSWORD_FIXTURES = [
  'Ex7!mP2a',
  'Br4@vO8z',
  'Lu6#cA1s',
  'Ma3$N9ia',
  'Ri8%oT5e',
  'So2&lE6m',
]

const SEEDS = [
  {
    id: 101,
    login: 'bar.demo-101',
    nome: 'Lucas',
    sobrenome: 'Almeida',
    ativo: true,
  },
  {
    id: 102,
    login: 'bar.demo-102',
    nome: 'Lucas',
    sobrenome: 'Almeida',
    ativo: false,
  },
  {
    id: 103,
    login: 'bar.demo-103',
    nome: 'Marina',
    sobrenome: 'Costa',
    ativo: true,
  },
]

function namesFrom(input) {
  const nome = typeof input?.nome === 'string' ? input.nome.trim() : ''
  const sobrenome =
    typeof input?.sobrenome === 'string' ? input.sobrenome.trim() : ''
  if (!nome || !sobrenome) throw new Error('Preencha o nome e o sobrenome.')
  if (nome.length > 80) throw new Error('Use até 80 caracteres no nome.')
  if (sobrenome.length > 100)
    throw new Error('Use até 100 caracteres no sobrenome.')
  return { nome, sobrenome }
}

async function fingerprint(password) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(password)
  )
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}

export function createMockBartenderService({ delayMs = 180 } = {}) {
  let serial = 103,
    passwordIndex = 0
  const accounts = new Map()
  let ready

  async function wait() {
    // A simulação só inicializa quando uma de suas operações é usada.
    ready ??= Promise.all(
      SEEDS.map(async (seed, index) => {
        accounts.set(seed.id, {
          ...seed,
          criado_em: '2026-10-18T12:00:00.000Z',
          digest: await fingerprint(PASSWORD_FIXTURES[index]),
        })
      })
    )
    await ready
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
  }

  function find(id) {
    const account = accounts.get(id)
    if (!account) throw new Error('Conta não encontrada na simulação.')
    return account
  }

  async function credential(account) {
    let password, digest
    do {
      password = PASSWORD_FIXTURES[passwordIndex++ % PASSWORD_FIXTURES.length]
      digest = await fingerprint(password)
    } while (digest === account.digest)
    account.digest = digest
    return {
      bartender: publicAccount(account),
      credencial: { login: account.login, senha: password },
    }
  }

  return {
    mode: 'simulation',
    async list() {
      await wait()
      return [...accounts.values()].map(publicAccount)
    },
    async create(input) {
      const names = namesFrom(input)
      await wait()
      serial += 1
      const account = {
        id: serial,
        login: `bar.demo-${serial}`,
        ...names,
        ativo: true,
        criado_em: new Date().toISOString(),
      }
      const result = await credential(account)
      accounts.set(account.id, account)
      // Mesmo formato do POST /dono/bartenders: dados + senha_inicial.
      return {
        ...result.bartender,
        senha_inicial: result.credencial.senha,
      }
    },
    async setActive(id, ativo) {
      if (typeof ativo !== 'boolean')
        throw new Error('Situação da conta inválida.')
      await wait()
      const account = find(id)
      account.ativo = ativo
      return publicAccount(account)
    },
    async resetPassword(id) {
      await wait()
      const result = await credential(find(id))
      return { ...result.bartender, senha_inicial: result.credencial.senha }
    },
    async login({ login, senha }) {
      await wait()
      const identifier =
        typeof login === 'string' ? login.trim().toLowerCase() : ''
      const account = [...accounts.values()].find(
        (item) => item.login === identifier
      )
      const digest = typeof senha === 'string' ? await fingerprint(senha) : ''
      if (!account?.ativo || account.digest !== digest) {
        throw new Error(
          'Identificador ou senha incorretos, ou conta desativada.'
        )
      }
      return { bartender: publicAccount(account) }
    },
  }
}

// Estado apenas em memória, compartilhado pelas duas telas sem recarregamento.
export const bartenderService = createMockBartenderService()
