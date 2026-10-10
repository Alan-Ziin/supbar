import { useState } from 'react'
import { Scanner } from '@yudiel/react-qr-scanner'
import { API_URL } from './api'

function Bar() {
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
    sessionStorage.removeItem('chave_bar')
    setChave('')
    limparLeitura()
  }

  async function lerCodigo(codigosDetectados) {
    if (consultando || codigosDetectados.length === 0) return
    const codigo = codigosDetectados[0].rawValue

    setConsultando(true)
    try {
      const resposta = await fetch(`${API_URL}/retirada/${encodeURIComponent(codigo)}`, {
        headers: { 'X-API-Key': chave },
      })
      if (resposta.ok) {
        setPedido(await resposta.json())
        setCodigoLido(codigo)
      } else if (resposta.status === 404) {
        setAviso('QR inválido.')
      } else if (resposta.status === 409) {
        setAviso('Esse pedido já foi retirado.')
      } else if (resposta.status === 401 || resposta.status === 403) {
        sair()
      } else {
        setAviso('Erro ao consultar o pedido.')
      }
    } catch {
      setAviso('Sem conexão com o servidor.')
    } finally {
      setConsultando(false)
    }
  }

  async function confirmarRetirada() {
    setRetirando(true)
    try {
      const resposta = await fetch(`/api/retirada/${encodeURIComponent(codigoLido)}`, {
        method: 'POST',
        headers: { 'X-API-Key': chave },
      })
      if (resposta.ok) {
        setConcluido(true)
      } else if (resposta.status === 409) {
        setPedido(null)
        setAviso('Esse pedido já foi retirado.')
      } else if (resposta.status === 404) {
        setPedido(null)
        setAviso('QR inválido.')
      } else if (resposta.status === 401 || resposta.status === 403) {
        sair()
      } else {
        setAviso('Erro ao confirmar a retirada.')
      }
    } catch {
      setAviso('Sem conexão com o servidor. Tente de novo.')
    } finally {
      setRetirando(false)
      setConfirmando(false)
    }
  }

  // tela 1: pedir a chave
  if (!chave) {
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
          <button type="submit" disabled={!digitada}>Entrar</button>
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
            <button onClick={() => setConfirmando(true)}>Confirmar retirada</button>
          )}

          {!concluido && confirmando && (
            <div>
              <p>Tem certeza que deseja retirar o pedido #{pedido.id}?</p>
              <button onClick={confirmarRetirada} disabled={retirando}>
                {retirando ? 'Confirmando...' : 'Sim, retirar'}
              </button>
              <button onClick={() => setConfirmando(false)} disabled={retirando}>
                Cancelar
              </button>
            </div>
          )}
        </div>
      )}

      {(pedido || aviso) && <button onClick={limparLeitura}>Ler outro QR</button>}
    </div>
  )
}

export default Bar