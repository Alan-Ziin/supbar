import { useState, useEffect } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { API_URL } from './api'

function textoSituacao(pedido) {
  if (pedido.status === 'retirado') return 'Retirado'
  if (pedido.status_pagamento === 'pago') return 'Pago - mostre o QR no balcão'
  return 'Aguardando pagamento'
}

function PagarComPix({ pedidoId }) {
  const [pix, setPix] = useState(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [copiado, setCopiado] = useState(false)

  function opcoes() {
    return {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid_client: localStorage.getItem('uuid_cliente') }),
    }
  }

  async function gerar() {
    setCarregando(true)
    setErro('')
    try {
      const resposta = await fetch(`${API_URL}/pedido/${pedidoId}/pix`, opcoes())
      const dados = await resposta.json()
      if (resposta.ok) {
        setPix(dados)
      } else {
        setErro(typeof dados.detail === 'string' ? dados.detail : 'Não foi possível gerar o Pix.')
      }
    } catch {
      setErro('Sem conexão com o servidor.')
    } finally {
      setCarregando(false)
    }
  }

  // enquanto o Pix está na tela, pergunta ao servidor se já foi pago
  useEffect(() => {
    if (!pix) return
    const timer = setInterval(() => {
      fetch(`${API_URL}/pedido/${pedidoId}/confirmar-pagamento`, opcoes()).catch(() => {})
    }, 4000)
    return () => clearInterval(timer)
  }, [pix, pedidoId])

  async function copiar() {
    try {
      await navigator.clipboard.writeText(pix.qr_code)
      setCopiado(true)
    } catch {
      setErro('Não consegui copiar. Selecione o código e copie manualmente.')
    }
  }

  if (!pix) {
    return (
      <div>
        <button onClick={gerar} disabled={carregando}>
          {carregando ? 'Gerando Pix...' : 'Pagar com Pix'}
        </button>
        {erro && <p>{erro}</p>}
      </div>
    )
  }

  if (!pix.qr_code) {
    return <p>Processando pagamento...</p>
  }

  return (
    <div>
      <p>Pague com Pix: escaneie o QR no app do seu banco ou copie o código.</p>
      <div style={{ background: 'white', padding: 24, display: 'inline-block' }}>
        <QRCodeSVG value={pix.qr_code} size={280} level="M" />
      </div>
      <p>
        <button onClick={copiar}>{copiado ? 'Copiado!' : 'Copiar código Pix'}</button>
      </p>
      {erro && <p>{erro}</p>}
    </div>
  )
}

function MeusPedidos() {
  const [pedidos, setPedidos] = useState([])

  useEffect(() => {
    function carregar() {
      const uuid = localStorage.getItem('uuid_cliente')
      if (!uuid) return

      fetch(`${API_URL}/clientes/${uuid}/pedidos`)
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
          
          {pedido.status_pagamento === 'aguardando_pagamento' && (
          <PagarComPix pedidoId={pedido.id} />
          )}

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