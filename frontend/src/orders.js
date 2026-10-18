export function podeRetirar(pedido) {
  return (
    pedido.status_pagamento === 'pago' &&
    !['retirado', 'cancelado', 'reembolsado'].includes(pedido.status) &&
    Boolean(pedido.codigo_retirada)
  )
}

export function textoSituacao(pedido) {
  if (pedido.status === 'retirado') return 'Retirado'
  if (pedido.status === 'cancelado' || pedido.status_pagamento === 'cancelado')
    return 'Cancelado'
  if (pedido.status_pagamento === 'reembolsado') return 'Reembolsado'
  if (pedido.status_pagamento === 'pago') return 'Pagamento confirmado'
  if (pedido.status_pagamento === 'aguardando_pagamento')
    return 'Aguardando pagamento'
  return 'Pagamento em processamento'
}
