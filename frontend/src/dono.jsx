import { useEffect, useMemo, useState } from 'react'
import { API_URL } from './api'
import BartendersPanel from './staff/BartendersPanel'
import { followInternalLink } from './navigation'
import { createOwnerBartendersApi } from './staff/ownerApi'
import OperationsLayout from './operations/OperationsLayout'
import OperationNotice from './operations/OperationNotice'
import OwnerProducts from './operations/OwnerProducts'
import KeyAccess from './operations/KeyAccess'
import Icon from './Icon'
import { fetchJson } from './http'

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
        const dados = await fetchJson(`${API_URL}/dono/cardapio`, {
          headers: { 'X-API-Key': chave },
          signal: controller.signal,
          cache: 'no-store',
        })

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
      await fetchJson(`${API_URL}/dono/verificar`, {
        headers: { 'X-API-Key': valorChave },
      })

      setChave(valorChave)
      setChaveDigitada('')
    } catch (falha) {
      setErro(
        falha.status === 401 || falha.status === 403
          ? 'Chave inválida.'
          : 'Não foi possível entrar. Confira sua conexão e tente novamente.'
      )
    } finally {
      setOcupado(false)
    }
  }

  async function enviar(caminho, corpo) {
    return fetchJson(`${API_URL}${caminho}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': chave,
      },
      body: corpo,
    })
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
        !falha.status
          ? 'Não foi possível confirmar a alteração. Confira sua conexão e atualize a lista antes de tentar novamente.'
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
    document.getElementById('nome-produto')?.focus()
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
      setErro(
        falha.status
          ? falha.message || 'Não foi possível alterar a disponibilidade.'
          : 'Não foi possível confirmar a alteração. Confira sua conexão e atualize a lista antes de tentar novamente.'
      )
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
      <OperationsLayout>
        <KeyAccess
          title="Área do dono"
          intro="Seu cardápio. Sua equipe. Tudo no ritmo da festa."
          label="Chave de acesso"
          placeholder="Digite a chave do dono"
          value={chaveDigitada}
          onChange={setChaveDigitada}
          onSubmit={entrar}
          busy={ocupado}
          error={erro}
        >
          <a
            href="/dono/bartenders"
            onClick={(evento) => followInternalLink(evento, '/dono/bartenders')}
          >
            Ver prévia com dados simulados de bartenders
          </a>
        </KeyAccess>
      </OperationsLayout>
    )
  }

  const bloqueado = ocupado || carregandoLista
  return (
    <OperationsLayout
      identity={{ role: 'GESTÃO', name: 'Dono', detail: 'Acesso por chave' }}
      onLogout={sair}
      logoutDisabled={ocupado}
    >
      <div className="ops-page-heading">
        <div>
          <span className="ops-eyebrow">SUPBAR / NO CONTROLE</span>
          <h1>Área do dono</h1>
          <p>Prepare o cardápio e a equipe para a próxima rodada.</p>
        </div>
        <div className="ops-owner-summary" aria-label="Resumo do cardápio">
          <span>
            <strong>{carregandoLista ? '—' : produtos.length}</strong>Produtos
          </span>
          <span>
            <strong>
              {carregandoLista
                ? '—'
                : produtos.filter((produto) => produto.disponivel).length}
            </strong>
            Disponíveis
          </span>
        </div>
      </div>
      <nav className="ops-owner-tabs" aria-label="Seções da área do dono">
        <button
          type="button"
          aria-pressed={area === 'cardapio'}
          onClick={() => setArea('cardapio')}
          disabled={ocupado}
        >
          <Icon name="glass" size={18} /> Cardápio
        </button>
        <button
          type="button"
          aria-pressed={area === 'bartenders'}
          onClick={() => setArea('bartenders')}
          disabled={ocupado}
        >
          <Icon name="user" size={18} /> Bartenders
        </button>
      </nav>
      <div hidden={area !== 'cardapio'}>
        {erro && <OperationNotice variant="error" title={erro} />}
        {mensagem && <OperationNotice variant="success" title={mensagem} />}
        <OwnerProducts
          produtos={produtos}
          formulario={formulario}
          categorias={categorias}
          editandoId={editandoId}
          bloqueado={bloqueado}
          ocupado={ocupado}
          carregandoLista={carregandoLista}
          erroLista={erroLista}
          onSubmit={salvar}
          onChange={alterarCampo}
          onCancel={() => {
            limparFormulario()
            setErro('')
            setMensagem('')
          }}
          onEdit={editar}
          onAvailability={alterarDisponibilidade}
          onRefresh={() => setVersaoLista((valor) => valor + 1)}
        />
      </div>
      {area === 'bartenders' && (
        <BartendersPanel headingLevel={2} service={bartendersApi} />
      )}
    </OperationsLayout>
  )
}

export default Dono
