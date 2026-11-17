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

test('envio usa FormData com chave do dono e referência da foto atual', async () => {
  const imagem_url = 'https://res.cloudinary.com/unit/image/upload/old.webp'
  const file = new File(['unit-photo'], 'foto.png', { type: 'image/png' })
  const api = createOwnerProductsApi({
    baseUrl,
    ownerKey: 'unit-owner',
    request: async (url, options) => {
      assert.equal(url, `${baseUrl}/dono/cardapio/123/imagem`)
      assert.equal(options.method, 'POST')
      assert.equal(options.headers['X-API-Key'], 'unit-owner')
      assert.equal('Content-Type' in options.headers, false)
      assert.equal(options.body.get('imagem_atual'), imagem_url)
      assert.equal(options.body.get('arquivo').name, 'foto.png')
      assert.equal(options.timeoutMs, 90000)
      return {
        ...product,
        imagem_url: 'https://res.cloudinary.com/unit/image/upload/new.webp',
      }
    },
  })
  const result = await api.uploadImage({ ...product, imagem_url }, file)
  assert.ok(result.imagem_url.endsWith('/new.webp'))
})

test('remover foto confirma imagem null e não utiliza a rota de excluir produto', async () => {
  const imagem_url = 'https://res.cloudinary.com/unit/image/upload/old.webp'
  const api = createOwnerProductsApi({
    baseUrl,
    ownerKey: 'unit-owner',
    request: async (url, options) => {
      assert.equal(url, `${baseUrl}/dono/cardapio/123/imagem/remover`)
      assert.deepEqual(options.body, { imagem_atual: imagem_url })
      return { ...product, imagem_url: null }
    },
  })
  assert.equal(
    (await api.removeImage({ ...product, imagem_url })).imagem_url,
    null
  )
})

test('respostas de foto inconsistentes não viram sucesso', async () => {
  for (const response of [
    null,
    {},
    { id: 999, imagem_url: null },
    { id: 123, imagem_url: 'http://other.test/file' },
  ]) {
    const api = createOwnerProductsApi({
      baseUrl,
      ownerKey: 'unit-owner',
      request: async () => response,
    })
    await assert.rejects(
      api.uploadImage(
        product,
        new File(['unit'], 'foto.png', { type: 'image/png' })
      ),
      /conferir a foto/
    )
    await assert.rejects(api.removeImage(product), /confirmar a remoção/)
  }
})
