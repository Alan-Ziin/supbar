import MeusPedidos from './MeusPedidos'
import { useState, useEffect } from 'react'
import { API_URL } from './api'

function App() {
  const [itens, setItens] = useState([])
  const [carrinho, setCarrinho] = useState({}) // { idDoItem: quantidade }
  const [enviando, setEnviando] = useState(false)
  const [mensagem, setMensagem] = useState('')

  // identifica o cliente
  useEffect(() => {
    const uuidSalvo = localStorage.getItem('uuid_cliente')
    if (uuidSalvo) return

    fetch(`${API_URL}/clientes`, { method: 'POST' })
      .then((resposta) => resposta.json())
      .then((dados) => localStorage.setItem('uuid_cliente', dados.uuid))
  }, [])

  // carrega o cardápio
  useEffect(() => {
    fetch(`${API_URL}/cardapio`)
      .then((resposta) => resposta.json())
      .then((dados) => setItens(dados))
  }, [])

  function adicionar(id) {
    setCarrinho((atual) => {
      const quantidade = atual[id] || 0
      if (quantidade >= 20) return atual
      return { ...atual, [id]: quantidade + 1 }
    })
  }

  function remover(id) {
    setCarrinho((atual) => {
      const quantidade = atual[id] || 0
      return { ...atual, [id]: Math.max(quantidade - 1, 0) }
    })
  }

  const total = itens.reduce(
    (soma, item) => soma + item.preco * (carrinho[item.id] || 0),
    0
  )
  const quantidadeTotal = Object.values(carrinho).reduce((a, b) => a + b, 0)

  async function finalizarPedido() {
    const uuid = localStorage.getItem('uuid_cliente')
    if (!uuid) {
      setMensagem('Ainda estamos te identificando, tente recarregar a página.')
      return
    }

    const itensPedido = Object.entries(carrinho)
      .filter(([id, quantidade]) => quantidade > 0)
      .map(([id, quantidade]) => ({ item_id: Number(id), quantidade }))

    setEnviando(true)
    setMensagem('')
    try {
      const resposta = await fetch(`${API_URL}/pedido`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uuid_client: uuid, itens: itensPedido }),
      })
      const dados = await resposta.json()

      if (resposta.ok) {
        setCarrinho({})
        setMensagem('Pedido enviado!')
      } else {
        setMensagem(
          typeof dados.detail === 'string'
            ? dados.detail
            : 'Não foi possível enviar o pedido.'
        )
      }
    } catch {
      setMensagem('Sem conexão com o servidor. Tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div>
      <h1>Cardápio</h1>
      <ul>
        {itens.map((item) => (
          <li key={item.id}>
            {item.nome} - {item.preco_formatado}{' '}
            <button onClick={() => remover(item.id)} disabled={!carrinho[item.id]}>
              -
            </button>{' '}
            {carrinho[item.id] || 0}{' '}
            <button onClick={() => adicionar(item.id)}>+</button>
          </li>
        ))}
      </ul>

      <p>
        Total:{' '}
        {total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
      </p>
      <button
        onClick={finalizarPedido}
        disabled={enviando || quantidadeTotal === 0}
      >
        {enviando ? 'Enviando...' : 'Finalizar pedido'}
      </button>
      {mensagem && <p>{mensagem}</p>}
      <MeusPedidos />
    </div>
  )
}

export default App