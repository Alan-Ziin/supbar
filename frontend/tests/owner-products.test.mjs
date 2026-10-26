import test from 'node:test'
import assert from 'node:assert/strict'
import { createOwnerProductsApi } from '../src/operations/ownerProductsApi.js'

const baseUrl = 'https://supbar.onrender.com'
const product = {
  id: 123,
  nome: 'Água mineral',
  preco: '6.00',
  tipo: 'Bebidas',
  disponivel: true,
}

test('exclusão usa POST autenticado sem corpo e valida a confirmação do servidor', async () => {
  const api = createOwnerProductsApi({
    baseUrl,
    ownerKey: 'chave-do-teste',
    request: async (url, options) => {
      assert.equal(url, `${baseUrl}/dono/cardapio/123/excluir`)
      assert.equal(options.method, 'POST')
      assert.deepEqual(options.headers, { 'X-API-Key': 'chave-do-teste' })
      assert.equal('body' in options, false)
      assert.equal(options.cache, 'no-store')
      return { id: 123, excluido: true }
    },
  })
  assert.deepEqual(await api.remove(123), { id: 123, excluido: true })
})

test('resposta de exclusão incompleta ou de outro produto não vira sucesso', async () => {
  for (const response of [
    null,
    {},
    { id: 123, excluido: false },
    { id: 999, excluido: true },
  ]) {
    const api = createOwnerProductsApi({
      baseUrl,
      ownerKey: 'chave-do-teste',
      request: async () => response,
    })
    await assert.rejects(api.remove(123), /não confirmou a exclusão/)
  }
})

test('conferência lista os produtos sem cache com a mesma chave e suporta cancelamento', async () => {
  const controller = new AbortController()
  const api = createOwnerProductsApi({
    baseUrl,
    ownerKey: 'chave-do-teste',
    request: async (url, options) => {
      assert.equal(url, `${baseUrl}/dono/cardapio`)
      assert.deepEqual(options.headers, { 'X-API-Key': 'chave-do-teste' })
      assert.equal(options.signal, controller.signal)
      assert.equal(options.cache, 'no-store')
      return [product]
    },
  })
  assert.deepEqual(await api.list({ signal: controller.signal }), [product])
})

test('listagem inválida não permite inferir que o produto foi excluído', async () => {
  for (const response of [
    null,
    {},
    { itens: [] },
    [null],
    [{ nome: 'Sem ID' }],
  ]) {
    const api = createOwnerProductsApi({
      baseUrl,
      ownerKey: 'chave-do-teste',
      request: async () => response,
    })
    await assert.rejects(api.list(), /conferir a lista/)
  }
})
