import { useState } from 'react'
import { API_URL } from './api'

function Dono() {
  const [chaveDigitada, setChaveDigitada] = useState('')
  const [chave, setChave] = useState('')
  const [nome, setNome] = useState('')
  const [preco, setPreco] = useState('')
  const [tipo, setTipo] = useState('')
  const [disponivel, setDisponivel] = useState(true)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [mensagem, setMensagem] = useState('')

  async function entrar(evento) {
    evento.preventDefault()
    setCarregando(true)
    setErro('')

    const valorChave = chaveDigitada.trim()

    try {
      const resposta = await fetch(`${API_URL}/dono/verificar`, {
        headers: { 'X-API-Key': valorChave },
      })

      if (!resposta.ok) {
        setErro(
          resposta.status === 401 || resposta.status === 403
            ? 'Chave inválida.'
            : 'Não foi possível verificar o acesso.'
        )
        return
      }

      setChave(valorChave)
      setChaveDigitada('')
    } catch {
      setErro('Sem conexão com o servidor.')
    } finally {
      setCarregando(false)
    }
  }

  async function cadastrar(evento) {
    evento.preventDefault()
    setErro('')
    setMensagem('')

    if (!nome.trim() || !tipo.trim()) {
      setErro('Preencha o nome e a categoria.')
      return
    }

    setCarregando(true)

    try {
      const resposta = await fetch(`${API_URL}/dono/cardapio`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': chave,
        },
        body: JSON.stringify({
          nome: nome.trim(),
          preco,
          tipo: tipo.trim(),
          disponivel,
        }),
      })

      const dados = await resposta.json()

      if (!resposta.ok) {
        setErro(
          typeof dados.detail === 'string'
            ? dados.detail
            : 'Não foi possível cadastrar. Confira os campos.'
        )
        return
      }

      setMensagem(`Produto cadastrado! Código: ${dados.id}`)
      setNome('')
      setPreco('')
      setTipo('')
      setDisponivel(true)
    } catch {
      setErro('Não foi possível concluir. Confira o cardápio antes de tentar novamente.')
    } finally {
      setCarregando(false)
    }
  }

  function sair() {
    setChave('')
    setErro('')
    setMensagem('')
  }

  if (!chave) {
    return (
      <main>
        <h1>Área do dono</h1>

        <form onSubmit={entrar}>
          <label htmlFor="chave-dono">Chave de acesso</label>
          <input
            id="chave-dono"
            type="password"
            value={chaveDigitada}
            onChange={(evento) => setChaveDigitada(evento.target.value)}
            required
          />

          <button disabled={carregando}>
            {carregando ? 'Verificando...' : 'Entrar'}
          </button>
        </form>

        {erro && <p role="alert">{erro}</p>}
      </main>
    )
  }

  return (
    <main>
      <h1>Área do dono</h1>
      <button type="button" onClick={sair} disabled={carregando}>
        Sair
      </button>

      <h2>Cadastrar produto</h2>

      <form onSubmit={cadastrar}>
        <fieldset disabled={carregando}>
          <legend>Dados do produto</legend>

          <p>
            <label htmlFor="nome-produto">Nome</label>
            <input
              id="nome-produto"
              value={nome}
              onChange={(evento) => setNome(evento.target.value)}
              maxLength={100}
              required
            />
          </p>

          <p>
            <label htmlFor="preco-produto">Preço (R$)</label>
            <input
              id="preco-produto"
              type="number"
              min="0.01"
              max="999999.99"
              step="0.01"
              value={preco}
              onChange={(evento) => setPreco(evento.target.value)}
              required
            />
          </p>

          <p>
            <label htmlFor="tipo-produto">Categoria</label>
            <select
                id="tipo-produto"
                value={tipo}
                onChange={(evento) => setTipo(evento.target.value)}
                required
            >
                <option value="">Selecione uma categoria</option>
                <option value="Bebidas">Bebidas</option>
                <option value="Comidas">Comidas</option>
                <option value="Outros">Outros</option>
            </select>
            </p>

          <p>
            <label>
              <input
                type="checkbox"
                checked={disponivel}
                onChange={(evento) => setDisponivel(evento.target.checked)}
              />
              Disponível no cardápio
            </label>
          </p>

          <button type="submit">
            {carregando ? 'Salvando...' : 'Cadastrar produto'}
          </button>
        </fieldset>
      </form>

      {erro && <p role="alert">{erro}</p>}
      {mensagem && <p role="status">{mensagem}</p>}
    </main>
  )
}

export default Dono