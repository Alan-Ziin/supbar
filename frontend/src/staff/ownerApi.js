import { fetchJson } from '../http.js'
import { publicBartender } from './contracts.js'

export function createOwnerBartendersApi({
  baseUrl,
  ownerKey,
  onUnauthorized = () => {},
  request = fetchJson,
}) {
  async function send(path = '', options = {}) {
    try {
      return await request(`${baseUrl}/dono/bartenders${path}`, {
        ...options,
        ...(ownerKey && { headers: { 'X-API-Key': ownerKey } }),
        cache: 'no-store',
      })
    } catch (error) {
      if (error.status === 401) onUnauthorized()
      throw error
    }
  }
  return {
    mode: 'api',
    async list(options) {
      const data = await send('', options)
      if (!Array.isArray(data))
        throw new Error('Não foi possível ler as contas.')
      return data.map(publicBartender)
    },
    create({ nome, sobrenome }) {
      return send('', {
        method: 'POST',
        body: { nome: nome.trim(), sobrenome: sobrenome.trim() },
      })
    },
    async setActive(id, ativo) {
      return publicBartender(
        await send(`/${encodeURIComponent(id)}/status`, {
          method: 'POST',
          body: { ativo },
        })
      )
    },
    resetPassword(id) {
      return send(`/${encodeURIComponent(id)}/redefinir-senha`, {
        method: 'POST',
      })
    },
  }
}
