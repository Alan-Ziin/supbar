import { fetchJson } from '../http.js'
import { authStorage, readSession, saveSession } from './sessionStore.js'

export const OWNER_SESSION_KEY = 'supbar.owner.session.v1'

export function createOwnerSessionApi({
  baseUrl,
  storage = authStorage,
  request = fetchJson,
  onUnauthorized = () => {},
}) {
  const session = () => readSession(OWNER_SESSION_KEY, storage)
  function invalidate(previous) {
    const current = session()
    if (!current || current.access_token === previous?.access_token) {
      storage.removeItem(OWNER_SESSION_KEY)
      onUnauthorized()
    }
  }
  async function authenticated(url, options = {}) {
    const current = session()
    if (!current) {
      const error = Object.assign(
        new Error('Seu acesso expirou. Informe a chave novamente.'),
        { status: 401 }
      )
      invalidate(current)
      throw error
    }
    const target = url.startsWith('/') ? `${baseUrl}${url}` : url
    if (!target.startsWith(`${baseUrl}/dono/`))
      throw new Error('Destino inválido para o acesso do dono.')
    const headers = {
      ...options.headers,
      Authorization: `Bearer ${current.access_token}`,
    }
    delete headers['X-API-Key']
    try {
      return await request(target, { ...options, headers, cache: 'no-store' })
    } catch (error) {
      if (error.status === 401) invalidate(current)
      throw error
    }
  }
  return {
    session,
    clear: () => storage.removeItem(OWNER_SESSION_KEY),
    hasSession: () => Boolean(session()),
    request: authenticated,
    async verify(options) {
      const result = await authenticated('/dono/verificar', options)
      if (result?.ok !== true)
        throw new Error('Não foi possível conferir o acesso do dono.')
      return result
    },
    async login(key) {
      const previous = session()
      try {
        const data = await request(`${baseUrl}/dono/sessoes`, {
          method: 'POST',
          headers: { 'X-API-Key': key.trim() },
          cache: 'no-store',
        })
        return saveSession(OWNER_SESSION_KEY, data, storage)
      } catch (error) {
        if (error.status === 401) invalidate(previous)
        throw error
      }
    },
    async logout() {
      const current = session()
      storage.removeItem(OWNER_SESSION_KEY)
      if (!current) return
      try {
        await request(`${baseUrl}/dono/sessoes/sair`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${current.access_token}` },
          cache: 'no-store',
        })
      } catch (error) {
        if (error.status !== 401) throw error
      }
    },
  }
}
