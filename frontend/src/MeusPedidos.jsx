import { useState, useEffect, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'

function textoSituacao(pedido) {
  if (pedido.status === 'retirado') return 'Retirado'
  if (pedido.status_pagamento === 'pago') return 'Pago - mostre o QR no balcão'
  return 'Aguardando pagamento'
}

async function solicitarPagamento(pedidoId, acao) {
  const uuid = localStorage.getItem('uuid_cliente')
  if (!uuid) throw new Error('Não foi possível identificar seu pedido. Recarregue a página.')
  let resposta, dados
  try {
    resposta = await fetch(`/api/pedido/${pedidoId}/${acao}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid_client: uuid }),
    })
    dados = await resposta.json()
  } catch {
    throw new Error('Não foi possível acessar o servidor. Tente novamente.')
  }
  if (!resposta.ok) {
    throw new Error(typeof dados.detail === 'string' ? dados.detail : 'Não foi possível consultar o pagamento.')
  }
  return dados
}

function mensagemPagamento(dados) {
  return dados.status_pagamento === 'pago'
    ? 'Pagamento confirmado! Confira seu pedido abaixo.'
    : 'Pagamento ainda não confirmado. Aguarde ou toque em Verificar pagamento.'
}

function PagarPedido({ pedido, onVerificado }) {
  const [mensagem, setMensagem] = useState('')
  const [carregando, setCarregando] = useState(false)

  async function pagar() {
    setCarregando(true)
    setMensagem('')
    try {
      const dados = await solicitarPagamento(pedido.id, 'checkout')
      window.location.assign(dados.checkout_url)
    } catch (erro) {
      setMensagem(erro.message || 'Sem conexão com o servidor.')
    } finally {
      setCarregando(false)
    }
  }

  async function verificar() {
    setCarregando(true)
    setMensagem('Verificando pagamento...')
    try {
      const dados = await solicitarPagamento(pedido.id, 'confirmar-pagamento')
      setMensagem(mensagemPagamento(dados))
      onVerificado()
    } catch (erro) {
      setMensagem(erro.message || 'Sem conexão com o servidor.')
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div>
      {!pedido.pix_iniciado && (
        <button onClick={pagar} disabled={carregando}>
          {carregando ? 'Aguarde...' : pedido.checkout_iniciado ? 'Continuar pagamento' : 'Pagar no Mercado Pago'}
        </button>
      )}
      {(pedido.checkout_iniciado || pedido.pix_iniciado) && (
        <button onClick={verificar} disabled={carregando}>Verificar pagamento</button>
      )}
      {mensagem && <p role="status">{mensagem}</p>}
    </div>
  )
}

function MeusPedidos() {
  const [pedidos, setPedidos] = useState([])
  const [mensagemRetorno, setMensagemRetorno] = useState({ pedidoId: null, texto: '' })
  const [atualizacao, setAtualizacao] = useState(0)
  const confirmacaoRetorno = useRef(null)

  useEffect(() => {
    let ativo = true
    function carregar() {
      const uuid = localStorage.getItem('uuid_cliente')
      if (!uuid) return

      fetch(`/api/clientes/${uuid}/pedidos`)
        .then((resposta) => (resposta.ok ? resposta.json() : null))
        .then((dados) => {
          if (ativo && dados) setPedidos(dados)
        })
        .catch(() => {})
    }

    carregar()
    // Atualiza apenas o banco do aplicativo; não consulta o Mercado Pago a cada intervalo.
    const timer = setInterval(carregar, 5000)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [atualizacao])

  useEffect(() => {
    let ativo = true
    const parametros = new URLSearchParams(window.location.search)
    const pedidoId = parametros.get('pedido')
    if (!confirmacaoRetorno.current && parametros.get('checkout') === 'retorno'
        && /^[1-9][0-9]*$/.test(pedidoId || '') && localStorage.getItem('uuid_cliente')) {
      // Uma consulta ao voltar; nenhum status recebido na URL aprova o pedido.
      // A mesma promessa também evita duplicação no StrictMode do React.
      confirmacaoRetorno.current = { pedidoId, consulta: solicitarPagamento(pedidoId, 'confirmar-pagamento') }
      parametros.delete('checkout')
      parametros.delete('pedido')
      const query = parametros.toString()
      window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash)
    }
    const retorno = confirmacaoRetorno.current
    if (retorno) {
      retorno.consulta
        .then((dados) => {
          if (ativo) {
            setMensagemRetorno({ pedidoId: retorno.pedidoId, texto: mensagemPagamento(dados) })
            setAtualizacao((valor) => valor + 1)
          }
        })
        .catch((erro) => {
          if (ativo) setMensagemRetorno({ pedidoId: retorno.pedidoId, texto: erro.message })
        })
    }
    return () => {
      ativo = false
    }
  }, [])

  const pedidoRetorno = pedidos.find((pedido) => String(pedido.id) === mensagemRetorno.pedidoId)
  const textoRetorno = pedidoRetorno?.status_pagamento === 'pago'
    ? mensagemPagamento(pedidoRetorno)
    : mensagemRetorno.texto

  return (
    <div id="meus-pedidos">
      <h2>Meus pedidos</h2>
      {textoRetorno && <p role="status">{textoRetorno}</p>}
      {pedidos.length === 0 && <p>Você ainda não fez pedidos.</p>}

      {pedidos.map((pedido) => (
        <div key={pedido.id}>
          <h3>Pedido #{pedido.id}</h3>
          <p>{textoSituacao(pedido)}</p>
          {pedido.status_pagamento === 'aguardando_pagamento' && (
            <PagarPedido pedido={pedido} onVerificado={() => setAtualizacao((valor) => valor + 1)} />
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
