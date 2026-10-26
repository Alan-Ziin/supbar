import { fetchJson } from '../http.js'

export function createOwnerProductsApi({
  baseUrl,
  ownerKey,
  request = fetchJson,
}) {
  const options = { headers: { 'X-API-Key': ownerKey }, cache: 'no-store' }
  return {
    async list({ signal } = {}) {
      const data = await request(`${baseUrl}/dono/cardapio`, {
        ...options,
        signal,
      })
      if (
        !Array.isArray(data) ||
        data.some((item) => !Number.isInteger(item?.id))
      ) {
        throw new Error('Não foi possível conferir a lista de produtos.')
      }
      return data
    },
    async remove(id) {
      const data = await request(
        `${baseUrl}/dono/cardapio/${encodeURIComponent(id)}/excluir`,
        { ...options, method: 'POST' }
      )
      if (data?.id !== id || data.excluido !== true) {
        throw new Error(
          'A resposta não confirmou a exclusão. Vamos conferir a lista.'
        )
      }
      return data
    },
  }
}
