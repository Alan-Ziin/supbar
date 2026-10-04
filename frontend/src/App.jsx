import { useState, useEffect } from 'react'

function App() {
  const [itens, setItens] = useState([])

  useEffect(() => {
    const uuidSalvo = localStorage.getItem("uuid_cliente")
    if (uuidSalvo) return

    fetch('/api/clientes', { method: 'POST' })
    .then((resposta) => resposta.json())
    .then((dados) => localStorage.setItem('uuid_cliente', dados.uuid))
  }, [])

  useEffect(() => {
    fetch('/api/cardapio')
      .then((resposta) => resposta.json())
      .then((dados) => setItens(dados))
  }, [])

  return (
    <div>
      <h1>Cardápio</h1>
      <ul>
        {itens.map((item) => (
          <li key={item.id}>
            {item.nome} - {item.preco_formatado}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default App