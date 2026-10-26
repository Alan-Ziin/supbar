import { useState } from 'react'
import { Scanner } from '@yudiel/react-qr-scanner'
import { API_URL } from './api'
import { fetchJson } from './http'

function Bar({ api, onLogout }) {
  const [chave, setChave] = useState(sessionStorage.getItem('chave_bar') || '')
  const [digitada, setDigitada] = useState('')
  const [erroLogin, setErroLogin] = useState('')
  const [erroCamera, setErroCamera] = useState('')

  const [pedido, setPedido] = useState(null)
  const [codigoLido, setCodigoLido] = useState('')
  const [aviso, setAviso] = useState('')
  const [consultando, setConsultando] = useState(false)

  const [confirmando, setConfirmando] = useState(false)
  const [retirando, setRetirando] = useState(false)
  const [concluido, setConcluido] = useState(false)

  function consultar(caminho, opcoes = {}) {
    if (api) return api.request(caminho, opcoes)
    return fetchJson(`${API_URL}${caminho}`, {
      ...opcoes,
      headers: { 'X-API-Key': chave },
      cache: 'no-store',
    })
  }

  async function entrar(evento) {
    evento.preventDefault()
    setErroLogin('')
    try {
      const resposta = await fetch(`${API_URL}/bar/verificar`, {
        headers: { 'X-API-Key': digitada },
      })
      if (resposta.ok) {
        sessionStorage.setItem('chave_bar', digitada)
        setChave(digitada)
        setDigitada('')
      } else {
        setErroLogin('Chave inválida.')
      }
    } catch {
      setErroLogin('Sem conexão com o servidor.')
    }
  }

  function limparLeitura() {
    setPedido(null)
    setCodigoLido('')
    setAviso('')
    setConfirmando(false)
    setConcluido(false)
  }

  function sair() {
    if (api) {
      onLogout()
      return
    }
    sessionStorage.removeItem('chave_bar')
    setChave('')
    limparLeitura()
  }

  async function lerCodigo(codigosDetectados) {
    if (consultando || codigosDetectados.length === 0) return
    const codigo = codigosDetectados[0].rawValue

    setConsultando(true)
    try {
      const dados = await consultar(`/retirada/${encodeURIComponent(codigo)}`)
      setPedido(dados)
      setCodigoLido(codigo)
    } catch (falha) {
      if (falha.status === 404) {
        setAviso('QR inválido.')
      } else if (falha.status === 409) {
        setAviso('Esse pedido já foi retirado.')
      } else if (falha.status === 401 || (!api && falha.status === 403)) {
        if (!api) sair()
      } else {
        setAviso(falha.message || 'Erro ao consultar o pedido.')
      }
    } finally {
      setConsultando(false)
    }
  }

  async function confirmarRetirada() {
    setRetirando(true)
    try {
      await consultar(`/retirada/${encodeURIComponent(codigoLido)}`, {
        method: 'POST',
      })
      setConcluido(true)
    } catch (falha) {
      if (falha.status === 409) {
        setPedido(null)
        setAviso('Esse pedido já foi retirado.')
      } else if (falha.status === 404) {
        setPedido(null)
        setAviso('QR inválido.')
      } else if (falha.status === 401 || (!api && falha.status === 403)) {
        if (!api) sair()
      } else {
        setAviso(falha.message || 'Erro ao confirmar a retirada.')
      }
    } finally {
      setRetirando(false)
      setConfirmando(false)
    }
  }

  // tela 1: pedir a chave
  if (!api && !chave) {
    return (
      <div>
        <h1>Área do bar</h1>
        <form onSubmit={entrar}>
          <input
            type="password"
            value={digitada}
            onChange={(e) => setDigitada(e.target.value)}
            placeholder="Chave do bar"
            autoComplete="off"
          />
          <button type="submit" disabled={!digitada}>
            Entrar
          </button>
        </form>
        {erroLogin && <p>{erroLogin}</p>}
      </div>
    )
  }

  // tela 2: scanner, itens e confirmação
  return (
    <div>
      <h1>Retirada de pedidos</h1>
      <button onClick={sair}>Sair</button>

      {!pedido && !aviso && (
        <Scanner
          onScan={lerCodigo}
          onError={(erro) => setErroCamera(String(erro?.message || erro))}
          constraints={{ facingMode: 'environment' }}
          formats={['qr_code']}
        />
      )}
      {erroCamera && <p>Erro da câmera: {erroCamera}</p>}
      {consultando && <p>Consultando...</p>}
      {aviso && <p>{aviso}</p>}

      {pedido && (
        <div>
          <h2>Pedido #{pedido.id}</h2>
          <ul>
            {pedido.itens.map((item, indice) => (
              <li key={indice}>
                {item.quantidade}x {item.nome}
              </li>
            ))}
          </ul>

          {concluido && <p>Pedido retirado!</p>}

          {!concluido && !confirmando && (
            <button onClick={() => setConfirmando(true)}>
              Confirmar retirada
            </button>
          )}

          {!concluido && confirmando && (
            <div>
              <p>Tem certeza que deseja retirar o pedido #{pedido.id}?</p>
              <button onClick={confirmarRetirada} disabled={retirando}>
                {retirando ? 'Confirmando...' : 'Sim, retirar'}
              </button>
              <button
                onClick={() => setConfirmando(false)}
                disabled={retirando}
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      )}

      {(pedido || aviso) && (
        <button onClick={limparLeitura}>Ler outro QR</button>
      )}
    </div>
  )
}

export default Bar
