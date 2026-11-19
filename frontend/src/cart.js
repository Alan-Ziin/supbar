export const CART_KEY = 'supbar.carrinho.v1'
export const MAX_UNIDADES_PEDIDO = 10

export function categoriaDo(item) {
  const tipo = String(item.tipo || 'Outros').trim() || 'Outros'
  if (/^bebidas?$/i.test(tipo)) return 'Bebidas'
  if (/^combos?$/i.test(tipo)) return 'Combos'
  return tipo
}

export function normalizarBusca(texto) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function sanitizarCarrinho(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const resultado = {}
  let restantes = MAX_UNIDADES_PEDIDO
  for (const [id, qty] of Object.entries(value)) {
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(qty) || qty <= 0) continue
    const quantidade = Math.min(qty, restantes)
    resultado[id] = quantidade
    restantes -= quantidade
    if (!restantes) break
  }
  return resultado
}

export function alterarQuantidade(carrinho, id, delta) {
  const atual = sanitizarCarrinho(carrinho)
  const chave = String(id)
  if (!/^\d+$/.test(chave) || !Number.isSafeInteger(delta)) return atual
  const total = Object.values(atual).reduce(
    (soma, quantidade) => soma + quantidade,
    0
  )
  const limite = MAX_UNIDADES_PEDIDO - total + (atual[chave] || 0)
  const quantidade = Math.min(limite, Math.max(0, (atual[chave] || 0) + delta))
  if (quantidade) atual[chave] = quantidade
  else delete atual[chave]
  return atual
}

export function resumoCarrinho(itens, carrinho) {
  const selecionados = itens.filter((item) => carrinho[item.id] > 0)
  const quantidade = selecionados.reduce(
    (sum, item) => sum + carrinho[item.id],
    0
  )
  const centavos = selecionados.reduce(
    (sum, item) =>
      sum + Math.round(Number(item.preco) * 100) * carrinho[item.id],
    0
  )
  return { selecionados, quantidade, total: centavos / 100 }
}

export function montarPedido(uuid, selecionados, carrinho) {
  return {
    uuid_client: uuid,
    itens: selecionados.map((item) => ({
      item_id: item.id,
      quantidade: carrinho[item.id],
    })),
  }
}

export const moeda = (valor) =>
  Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
