import { fetchJson } from '../http.js'
import { publicBartender } from './contracts.js'
import { authStorage } from './sessionStore.js'
import {
  clearBartenderSession,
  readBartenderSession,
  saveBartenderSession,
} from './bartenderSession.js'

export function createBartenderApi({
  baseUrl,
  storage = authStorage,
  onUnauthorized = () => {},
  request = fetchJson,
}) {
  function expired() {
    const error = new Error('Sua sessão terminou. Entre novamente.')
    error.status = 401
    onUnauthorized()
    return error
  }
  async function authenticated(path, options = {}) {
    const session = readBartenderSession(storage)
    if (!session) throw expired()
    try {
      return await request(`${baseUrl}${path}`, {
        ...options,
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      })
    } catch (error) {
      if (error.status === 401) {
        const current = readBartenderSession(storage)
        // Uma resposta antiga não encerra uma sessão nova criada em paralelo.
        if (!current || current.access_token === session.access_token) {
          clearBartenderSession(storage)
          onUnauthorized()
        }
      }
      throw error
    }
  }
  return {
    mode: 'api',
    hasSession: () => Boolean(readBartenderSession(storage)),
    session: () => readBartenderSession(storage),
    async login({ login, senha }) {
      const previous = readBartenderSession(storage)
      let data
      try {
        data = await request(`${baseUrl}/bartenders/login`, {
          method: 'POST',
          body: { login: login.trim(), senha },
          cache: 'no-store',
        })
      } catch (error) {
        if (error.status === 401) {
          const current = readBartenderSession(storage)
          if (!current || current.access_token === previous?.access_token) {
            clearBartenderSession(storage)
            onUnauthorized()
          }
        }
        throw error
      }
      try {
        saveBartenderSession(data, storage)
      } catch (error) {
        clearBartenderSession(storage)
        throw error
      }
      return { bartender: publicBartender(data.bartender) }
    },
    async me(options) {
      return publicBartender(await authenticated('/bartenders/me', options))
    },
    request: authenticated,
    async logout() {
      const session = readBartenderSession(storage)
      // Sai deste navegador imediatamente, inclusive se a rede falhar.
      clearBartenderSession(storage)
      if (!session) return
      try {
        await request(`${baseUrl}/bartenders/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        })
      } catch (error) {
        if (error.status !== 401) throw error
      }
    },
  }
}
