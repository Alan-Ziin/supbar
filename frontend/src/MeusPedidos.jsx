import { useState, useEffect } from 'react'
import { QRCodeSVG } from 'qrcode.react'

function textoSituacao(pedido) {
  if (pedido.status === 'retirado') return 'Retirado'
  if (pedido.status_pagamento === 'pago') return 'Pago - mostre o QR no balcão'
  return 'Aguardando pagamento'
}

function MeusPedidos() {
  const [pedidos, setPedidos] = useState([])

  useEffect(() => {
    function carregar() {
      const uuid = localStorage.getItem('uuid_cliente')
      if (!uuid) return

      fetch(`/api/clientes/${uuid}/pedidos`)
        .then((resposta) => (resposta.ok ? resposta.json() : null))
        .then((dados) => {
          if (dados) setPedidos(dados)
        })
        .catch(() => {})
    }

    carregar()
    const timer = setInterval(carregar, 5000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div>
      <h2>Meus pedidos</h2>
      {pedidos.length === 0 && <p>Você ainda não fez pedidos.</p>}

      {pedidos.map((pedido) => (
        <div key={pedido.id}>
          <h3>Pedido #{pedido.id}</h3>
          <p>{textoSituacao(pedido)}</p>

          <ul>
            {pedido.itens.map((item, indice) => (
              <li key={indice}>
                {item.quantidade}x {item.nome}
              </li>
            ))}
          </ul>

          {pedido.codigo_retirada && (
            <div style={{ background: 'white', padding: 24, display: 'inline-block' }}>
              <QRCodeSVG value={pedido.codigo_retirada} size={260} level="M" />
            </div>
            )}
        </div>
      ))}
    </div>
  )
}

export default MeusPedidos