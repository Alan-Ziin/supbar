import test from 'node:test'
import assert from 'node:assert/strict'
import {
  alterarQuantidade,
  MAX_UNIDADES_PEDIDO,
  categoriaDo,
  montarPedido,
  normalizarBusca,
  resumoCarrinho,
  sanitizarCarrinho,
} from '../src/cart.js'
import { podeRetirar, textoSituacao } from '../src/orders.js'

test('pedido tem até dez unidades e itens zerados saem do carrinho', () => {
  assert.equal(MAX_UNIDADES_PEDIDO, 10)
  assert.deepEqual(alterarQuantidade({ 1: 10 }, 1, 1), { 1: 10 })
  assert.deepEqual(alterarQuantidade({ 1: 1 }, 1, -1), {})
  assert.deepEqual(alterarQuantidade({}, 1, -1), {})
})

test('limite soma produtos diferentes e diminuir libera espaço para outro item', () => {
  const cart = { 1: 6, 2: 4 }
  assert.deepEqual(alterarQuantidade(cart, 3, 1), cart)
  assert.deepEqual(alterarQuantidade(cart, 1, 1), cart)
  const reduced = alterarQuantidade(cart, 1, -1)
  assert.deepEqual(alterarQuantidade(reduced, 3, 1), { 1: 5, 2: 4, 3: 1 })
  assert.deepEqual(alterarQuantidade({ 1: 8 }, 2, 9), { 1: 8, 2: 2 })
})

test('estado persistido inválido não cria quantidades negativas, fracionadas ou identificadores estranhos', () => {
  assert.deepEqual(sanitizarCarrinho({ 1: 3, 2: -2, 3: 1.5, abc: 2, 4: 60 }), {
    1: 3,
    4: 7,
  })
  assert.deepEqual(sanitizarCarrinho(null), {})
  assert.deepEqual(sanitizarCarrinho([1, 2]), {})
})

test('carrinho antigo é limitado a dez unidades no total, inclusive após recarregar', () => {
  assert.deepEqual(sanitizarCarrinho({ 1: 20, 2: 20 }), { 1: 10 })
  assert.deepEqual(sanitizarCarrinho({ 1: 6, 2: 7, 3: 5 }), { 1: 6, 2: 4 })
  const restored = sanitizarCarrinho(
    Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, 1]))
  )
  assert.equal(
    Object.values(restored).reduce((sum, qty) => sum + qty, 0),
    10
  )
})

test('resumo ignora itens fora do cardápio e calcula valores em centavos', () => {
  const items = [
    { id: 1, preco: '0.10' },
    { id: 2, preco: '0.20' },
  ]
  const result = resumoCarrinho(items, { 1: 1, 2: 1, 99: 20 })
  assert.equal(result.total, 0.3)
  assert.equal(result.quantidade, 2)
  assert.equal(result.selecionados.length, 2)
})

test('payload mantém o contrato uuid_client e envia somente IDs e quantidades', () => {
  const payload = montarPedido(
    'cliente-teste',
    [{ id: 4, preco: 12, nome: 'Energético' }],
    { 4: 2 }
  )
  assert.deepEqual(payload, {
    uuid_client: 'cliente-teste',
    itens: [{ item_id: 4, quantidade: 2 }],
  })
  assert.equal('total' in payload, false)
})

test('busca ignora acentos e categorias extras continuam disponíveis', () => {
  assert.equal(normalizarBusca(' ÁGUA '), 'agua')
  assert.equal(categoriaDo({ tipo: 'bebida' }), 'Bebidas')
  assert.equal(categoriaDo({ tipo: 'combo' }), 'Combos')
  assert.equal(categoriaDo({ tipo: 'Outros itens' }), 'Outros itens')
})

test('QR de retirada exige pagamento pago, código e ausência de estado terminal', () => {
  const order = {
    status: 'criado',
    status_pagamento: 'pago',
    codigo_retirada: 'codigo',
  }
  assert.equal(podeRetirar(order), true)
  assert.equal(
    podeRetirar({ ...order, status_pagamento: 'aguardando_pagamento' }),
    false
  )
  assert.equal(podeRetirar({ ...order, status: 'retirado' }), false)
  assert.equal(podeRetirar({ ...order, status: 'cancelado' }), false)
  assert.equal(podeRetirar({ ...order, codigo_retirada: null }), false)
})

test('estado de retirada tem prioridade sobre status pago e estados desconhecidos não viram confirmação', () => {
  assert.equal(
    textoSituacao({ status: 'retirado', status_pagamento: 'pago' }),
    'Retirado'
  )
  assert.equal(
    textoSituacao({ status: 'criado', status_pagamento: 'desconhecido' }),
    'Pagamento em processamento'
  )
})
