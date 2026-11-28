// Regra do cardápio: o cliente vê "Últimas unidades!" de 1 a 20 unidades livres.
export const LIMITE_ULTIMAS_UNIDADES = 20

export const ESTADOS = {
  esgotado: { label: 'Esgotado', icon: 'close' },
  ultimas: { label: 'Últimas unidades', icon: 'info' },
  ok: { label: 'Estoque ok', icon: 'check' },
  sem_controle: { label: 'Sem controle', icon: 'minus' },
}

export function estadoDoProduto(produto) {
  if (produto.livre === null || produto.livre === undefined)
    return 'sem_controle'
  if (produto.livre <= 0) return 'esgotado'
  if (produto.livre <= LIMITE_ULTIMAS_UNIDADES) return 'ultimas'
  return 'ok'
}

// Itens sem contagem e combos sem composição são "sem controle", mas o dono
// precisa saber qual dos dois falta configurar.
export function rotuloDoEstado(produto) {
  const estado = estadoDoProduto(produto)
  if (estado !== 'sem_controle') return ESTADOS[estado].label
  return produto.tipo === 'Combos' ? 'Sem composição' : 'Sem contagem'
}

export function contarEstados(produtos) {
  const contagem = {
    total: produtos.length,
    esgotado: 0,
    ultimas: 0,
    ok: 0,
    sem_controle: 0,
    pausado: 0,
  }
  for (const produto of produtos) {
    contagem[estadoDoProduto(produto)] += 1
    if (!produto.disponivel) contagem.pausado += 1
  }
  return contagem
}

export function correspondeAoFiltro(produto, filtro) {
  if (!filtro) return true
  if (filtro === 'pausado') return !produto.disponivel
  return estadoDoProduto(produto) === filtro
}

const URGENCIA = { esgotado: 0, ultimas: 1, sem_controle: 2, ok: 3 }

export function ordenarPorUrgencia(produtos) {
  return produtos
    .map((produto, indice) => ({ produto, indice }))
    .sort(
      (a, b) =>
        URGENCIA[estadoDoProduto(a.produto)] -
          URGENCIA[estadoDoProduto(b.produto)] ||
        (a.produto.livre ?? Infinity) - (b.produto.livre ?? Infinity) ||
        a.indice - b.indice
    )
    .map(({ produto }) => produto)
}

export const sinal = (valor) =>
  valor > 0 ? `+${valor}` : valor < 0 ? `−${Math.abs(valor)}` : '0'
