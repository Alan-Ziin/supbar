import { useState, useEffect } from 'react'

function App() {
  const [itens, setItens] = useState([])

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