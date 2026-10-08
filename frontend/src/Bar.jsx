import { useState } from 'react'
import { Scanner } from '@yudiel/react-qr-scanner'


function Bar() {
    
  const [chave, setChave] = useState(sessionStorage.getItem('chave_bar') || '')
  const [digitada, setDigitada] = useState('')
  const [erroLogin, setErroLogin] = useState('')
  const [erroCamera, setErroCamera] = useState('')
  const [pedido, setPedido] = useState(null)
  const [aviso, setAviso] = useState('')
  const [consultando, setConsultando] = useState(false)

  async function entrar(evento) {
    evento.preventDefault() // impede a página de recarregar ao enviar o formulário
    setErroLogin('')
    try {
      const resposta = await fetch('/api/bar/verificar', {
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

  function sair() {
    sessionStorage.removeItem('chave_bar')
    setChave('')
    setPedido(null)
    setAviso('')
  }

  function lerOutro() {
    setPedido(null)
    setAviso('')
  }

  async function lerCodigo(codigosDetectados) {
    if (consultando || codigosDetectados.length === 0) return
    const codigo = codigosDetectados[0].rawValue

    setConsultando(true)
    try {
      const resposta = await fetch(`/api/retirada/${encodeURIComponent(codigo)}`, {
        headers: { 'X-API-Key': chave },
      })
      if (resposta.ok) {
        setPedido(await resposta.json())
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

  // tela 2: scanner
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
        <p>Pedido #{pedido.id} lido: {pedido.itens.length} item(ns).</p>
      )}
      {(pedido || aviso) && <button onClick={lerOutro}>Ler outro QR</button>}
    </div>
  )
}

export default Bar