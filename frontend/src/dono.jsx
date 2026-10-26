import { useEffect, useMemo, useState } from 'react'
import { API_URL } from './api'
import BartendersPanel from './staff/BartendersPanel'
import { followInternalLink } from './navigation'
import { createOwnerBartendersApi } from './staff/ownerApi'

const categorias = ['Bebidas', 'Combos', 'Outros']

function formularioVazio() {
  return {
    nome: '',
    preco: '',
    tipo: '',
    disponivel: true,
  }
}

function Dono() {
  const [area, setArea] = useState('cardapio')
  const [chaveDigitada, setChaveDigitada] = useState('')
  const [chave, setChave] = useState('')
  const [produtos, setProdutos] = useState([])
  const [formulario, setFormulario] = useState(formularioVazio)
  const [editandoId, setEditandoId] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [carregandoLista, setCarregandoLista] = useState(false)
  const [versaoLista, setVersaoLista] = useState(0)
  const [erro, setErro] = useState('')
  const [erroLista, setErroLista] = useState('')
  const [mensagem, setMensagem] = useState('')
  const bartendersApi = useMemo(
    () =>
      createOwnerBartendersApi({
        baseUrl: API_URL,
        ownerKey: chave,
        onUnauthorized: () => {
          setChave('')
          setArea('cardapio')
          setErro('Seu acesso expirou. Informe a chave novamente.')
        },
      }),
    [chave]
  )

  useEffect(() => {
    if (!chave) return

    const controller = new AbortController()

    async function carregar() {
      setCarregandoLista(true)
      setErroLista('')

      try {
        const resposta = await fetch(`${API_URL}/dono/cardapio`, {
          headers: { 'X-API-Key': chave },
          signal: controller.signal,
        })

        if (!resposta.ok) {
          throw new Error('Não foi possível carregar os produtos.')
        }

        const dados = await resposta.json()

        if (!controller.signal.aborted) {
          setProdutos(dados)
        }
      } catch (falha) {
        if (!controller.signal.aborted) {
          setErroLista(falha.message || 'Falha ao carregar os produtos.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregandoLista(false)
        }
      }
    }

    carregar()
    return () => controller.abort()
  }, [chave, versaoLista])

  function alterarCampo(campo, valor) {
    setFormulario((atual) => ({ ...atual, [campo]: valor }))
  }

  function limparFormulario() {
    setEditandoId(null)
    setFormulario(formularioVazio())
  }

  async function entrar(evento) {
    evento.preventDefault()
    setOcupado(true)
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
      setOcupado(false)
    }
  }

  async function enviar(caminho, corpo) {
    const resposta = await fetch(`${API_URL}${caminho}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': chave,
      },
      body: JSON.stringify(corpo),
    })

    const dados = await resposta.json()

    if (!resposta.ok) {
      throw new Error(
        typeof dados.detail === 'string'
          ? dados.detail
          : 'Não foi possível salvar. Confira os campos.'
      )
    }

    return dados
  }

  async function salvar(evento) {
    evento.preventDefault()
    setErro('')
    setMensagem('')

    if (!formulario.nome.trim() || !categorias.includes(formulario.tipo)) {
      setErro('Preencha o nome e selecione uma categoria.')
      return
    }

    setOcupado(true)

    try {
      const caminho =
        editandoId === null
          ? '/dono/cardapio'
          : `/dono/cardapio/${editandoId}/editar`

      await enviar(caminho, {
        ...formulario,
        nome: formulario.nome.trim(),
      })

      setMensagem(
        editandoId === null ? 'Produto cadastrado!' : 'Produto atualizado!'
      )
      limparFormulario()
      setVersaoLista((valor) => valor + 1)
    } catch (falha) {
      setErro(
        falha.message === 'Failed to fetch'
          ? 'Falha de conexão. Atualize a lista antes de tentar novamente.'
          : falha.message || 'Não foi possível concluir a operação.'
      )
    } finally {
      setOcupado(false)
    }
  }

  function editar(produto) {
    setEditandoId(produto.id)
    setFormulario({
      nome: produto.nome,
      preco: produto.preco,
      tipo: categorias.includes(produto.tipo) ? produto.tipo : '',
      disponivel: produto.disponivel,
    })
    setErro('')
    setMensagem('')
  }

  async function alterarDisponibilidade(produto) {
    setOcupado(true)
    setErro('')
    setMensagem('')

    try {
      await enviar(`/dono/cardapio/${produto.id}/disponibilidade`, {
        disponivel: !produto.disponivel,
      })

      setMensagem(
        produto.disponivel
          ? 'Produto pausado.'
          : 'Produto disponível no cardápio.'
      )
      setVersaoLista((valor) => valor + 1)
    } catch (falha) {
      setErro(falha.message || 'Não foi possível alterar a disponibilidade.')
    } finally {
      setOcupado(false)
    }
  }

  function sair() {
    setArea('cardapio')
    setChave('')
    setChaveDigitada('')
    setProdutos([])
    limparFormulario()
    setErro('')
    setErroLista('')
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
            disabled={ocupado}
            required
          />
          <button disabled={ocupado}>
            {ocupado ? 'Verificando...' : 'Entrar'}
          </button>
        </form>

        {erro && <p role="alert">{erro}</p>}
        <p>
          <a
            href="/dono/bartenders"
            onClick={(evento) => followInternalLink(evento, '/dono/bartenders')}
          >
            Ver prévia com dados simulados de bartenders
          </a>
        </p>
      </main>
    )
  }

  const bloqueado = ocupado || carregandoLista

  return (
    <main>
      <h1>Área do dono</h1>
      <button type="button" onClick={sair} disabled={ocupado}>
        Sair
      </button>

      <nav className="owner-section-tabs" aria-label="Seções da área do dono">
        <button
          type="button"
          aria-pressed={area === 'cardapio'}
          onClick={() => setArea('cardapio')}
          disabled={ocupado}
        >
          Cardápio
        </button>
        <button
          type="button"
          aria-pressed={area === 'bartenders'}
          onClick={() => setArea('bartenders')}
          disabled={ocupado}
        >
          Bartenders
        </button>
      </nav>

      <div hidden={area !== 'cardapio'}>
        <h2>
          {editandoId === null
            ? 'Cadastrar produto'
            : `Editar produto #${editandoId}`}
        </h2>

        <form onSubmit={salvar}>
          <fieldset disabled={bloqueado}>
            <legend>Dados do produto</legend>

            <p>
              <label htmlFor="nome-produto">Nome</label>
              <input
                id="nome-produto"
                value={formulario.nome}
                onChange={(evento) => alterarCampo('nome', evento.target.value)}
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
                value={formulario.preco}
                onChange={(evento) =>
                  alterarCampo('preco', evento.target.value)
                }
                required
              />
            </p>

            <p>
              <label htmlFor="tipo-produto">Categoria</label>
              <select
                id="tipo-produto"
                value={formulario.tipo}
                onChange={(evento) => alterarCampo('tipo', evento.target.value)}
                required
              >
                <option value="">Selecione uma categoria</option>
                {categorias.map((categoria) => (
                  <option key={categoria} value={categoria}>
                    {categoria}
                  </option>
                ))}
              </select>
            </p>

            <p>
              <label>
                <input
                  type="checkbox"
                  checked={formulario.disponivel}
                  onChange={(evento) =>
                    alterarCampo('disponivel', evento.target.checked)
                  }
                />
                Disponível no cardápio
              </label>
            </p>

            <button type="submit">
              {ocupado
                ? 'Salvando...'
                : editandoId === null
                  ? 'Cadastrar produto'
                  : 'Salvar alterações'}
            </button>

            {editandoId !== null && (
              <button
                type="button"
                onClick={() => {
                  limparFormulario()
                  setErro('')
                  setMensagem('')
                }}
              >
                Cancelar edição
              </button>
            )}
          </fieldset>
        </form>

        {erro && <p role="alert">{erro}</p>}
        {mensagem && <p role="status">{mensagem}</p>}

        <section>
          <h2>Produtos cadastrados</h2>
          <button
            type="button"
            disabled={bloqueado}
            onClick={() => setVersaoLista((valor) => valor + 1)}
          >
            Atualizar lista
          </button>

          {carregandoLista ? (
            <p>Carregando produtos...</p>
          ) : erroLista ? (
            <p role="alert">{erroLista}</p>
          ) : produtos.length === 0 ? (
            <p>Nenhum produto cadastrado.</p>
          ) : (
            <ul>
              {produtos.map((produto) => (
                <li key={produto.id}>
                  <strong>{produto.nome}</strong>
                  {' — '}
                  {Number(produto.preco).toLocaleString('pt-BR', {
                    style: 'currency',
                    currency: 'BRL',
                  })}
                  {' — '}
                  {produto.tipo}
                  {' — '}
                  {produto.disponivel ? 'Disponível' : 'Indisponível'}{' '}
                  <button
                    type="button"
                    disabled={bloqueado}
                    onClick={() => editar(produto)}
                  >
                    Editar
                  </button>{' '}
                  <button
                    type="button"
                    disabled={bloqueado || editandoId !== null}
                    onClick={() => alterarDisponibilidade(produto)}
                  >
                    {produto.disponivel ? 'Pausar' : 'Disponibilizar'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {area === 'bartenders' && (
        <BartendersPanel headingLevel={2} service={bartendersApi} />
      )}
    </main>
  )
}

export default Dono
