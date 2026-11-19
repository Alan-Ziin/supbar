import { fetchJson } from '../http.js'

export function createOwnerProductsApi({
  baseUrl,
  ownerKey,
  request = fetchJson,
}) {
  const options = {
    ...(ownerKey && { headers: { 'X-API-Key': ownerKey } }),
    cache: 'no-store',
  }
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
    async uploadImage(product, file) {
      const body = new FormData()
      body.append('arquivo', file)
      body.append('imagem_atual', product.imagem_url || '')
      const data = await request(
        `${baseUrl}/dono/cardapio/${product.id}/imagem`,
        {
          ...options,
          method: 'POST',
          body,
          timeoutMs: 90000,
        }
      )
      if (
        data?.id !== product.id ||
        typeof data.imagem_url !== 'string' ||
        !data.imagem_url.startsWith('https://res.cloudinary.com/')
      ) {
        throw new Error(
          'Não foi possível conferir a foto enviada. Atualize a lista.'
        )
      }
      return data
    },
    async removeImage(product) {
      const data = await request(
        `${baseUrl}/dono/cardapio/${product.id}/imagem/remover`,
        {
          ...options,
          method: 'POST',
          body: { imagem_atual: product.imagem_url || '' },
        }
      )
      if (data?.id !== product.id || data.imagem_url !== null) {
        throw new Error(
          'Não foi possível confirmar a remoção da foto. Atualize a lista.'
        )
      }
      return data
    },
  }
}
