import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { API_URL } from './api'
import BartendersPanel from './staff/BartendersPanel'
import { createOwnerBartendersApi } from './staff/ownerApi'
import OperationsLayout from './operations/OperationsLayout'
import OperationNotice from './operations/OperationNotice'
import OwnerProducts from './operations/OwnerProducts'
import OwnerWithdrawals from './operations/OwnerWithdrawals'
import OwnerStock from './operations/OwnerStock'
import ProductImageDialog from './operations/ProductImageDialog'
import KeyAccess from './operations/KeyAccess'
import Icon from './Icon'
import { createOwnerSessionApi, OWNER_SESSION_KEY } from './staff/ownerSession'
import DeleteProductDialog from './operations/DeleteProductDialog'
import { createOwnerProductsApi } from './operations/ownerProductsApi'

const categorias = ['Bebidas', 'Combos', 'Outros']
const OwnerDashboard = lazy(() => import('./operations/OwnerDashboard'))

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
  const [authenticated, setAuthenticated] = useState(false)
  const [checking, setChecking] = useState(true)
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [restoreError, setRestoreError] = useState('')
  const [produtos, setProdutos] = useState([])
  const [formulario, setFormulario] = useState(formularioVazio)
  const [editandoId, setEditandoId] = useState(null)
  const editandoRef = useRef(null)
  const [produtoParaExcluir, setProdutoParaExcluir] = useState(null)
  const [produtoFoto, setProdutoFoto] = useState(null)
  const [novoProduto, setNovoProduto] = useState(null)
  const [exclusoesAConferir, setExclusoesAConferir] = useState(new Set())
  const [ocupado, setOcupado] = useState(false)
  const [carregandoLista, setCarregandoLista] = useState(false)
  const [versaoLista, setVersaoLista] = useState(0)
  const [erro, setErro] = useState('')
  const [erroLista, setErroLista] = useState('')
  const [mensagem, setMensagem] = useState('')
  const limparFormulario = useCallback(() => {
    editandoRef.current = null
    setEditandoId(null)
    setFormulario(formularioVazio())
  }, [])
  const resetAccess = useCallback(() => {
    setAuthenticated(false)
    setArea('cardapio')
    setChaveDigitada('')
    setProdutos([])
    setEditandoId(null)
    setFormulario(formularioVazio())
    setErroLista('')
    setMensagem('')
    setProdutoParaExcluir(null)
    setProdutoFoto(null)
    setExclusoesAConferir(new Set())
    setRestoreError('')
  }, [])
  const sessionApi = useMemo(
    () =>
      createOwnerSessionApi({
        baseUrl: API_URL,
        onUnauthorized: () => {
          resetAccess()
          setErro('Seu acesso expirou. Informe a chave novamente.')
        },
      }),
    [resetAccess]
  )
  useEffect(() => {
    if (!authenticated) editandoRef.current = null
  }, [authenticated])
  const productsApi = useMemo(
    () =>
      createOwnerProductsApi({ baseUrl: API_URL, request: sessionApi.request }),
    [sessionApi]
  )
  const aplicarProdutos = useCallback(
    (dados) => {
      setProdutos(dados)
      setProdutoFoto((atual) =>
        atual ? dados.find((item) => item.id === atual.id) || null : null
      )
      setExclusoesAConferir(new Set())
      setProdutoParaExcluir((atual) =>
        atual ? dados.find((item) => item.id === atual.id) || atual : null
      )
      if (
        editandoRef.current !== null &&
        !dados.some((item) => item.id === editandoRef.current)
      )
        limparFormulario()
    },
    [limparFormulario]
  )
  const bartendersApi = useMemo(
    () =>
      createOwnerBartendersApi({
        baseUrl: API_URL,
        request: sessionApi.request,
      }),
    [sessionApi]
  )

  useEffect(() => {
    const controller = new AbortController()
    async function restore() {
      try {
        if (sessionApi.hasSession()) {
          await sessionApi.verify({ signal: controller.signal })
          if (!controller.signal.aborted) {
            setAuthenticated(true)
            setRestoreError('')
          }
        }
      } catch (failure) {
        if (!controller.signal.aborted && failure.status !== 401)
          setRestoreError(failure.message)
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }
    restore()
    return () => controller.abort()
  }, [sessionApi, restoreAttempt])

  useEffect(() => {
    function changed(event) {
      if (event.key !== OWNER_SESSION_KEY && event.key !== null) return
      if (event.newValue === null) sessionApi.clear()
      resetAccess()
      setErro('')
      setChecking(true)
      setRestoreAttempt((value) => value + 1)
    }
    window.addEventListener('storage', changed)
    const current = sessionApi.session()
    const timer = current
      ? setTimeout(
          () => {
            if (!sessionApi.hasSession()) {
              resetAccess()
              setErro('Seu acesso expirou. Informe a chave novamente.')
            }
          },
          Math.max(0, current.expires_at - Date.now())
        )
      : null
    return () => {
      window.removeEventListener('storage', changed)
      clearTimeout(timer)
    }
  }, [sessionApi, resetAccess, authenticated, restoreAttempt])

  useEffect(() => {
    if (!authenticated) return

    const controller = new AbortController()

    async function carregar() {
      setCarregandoLista(true)
      setErroLista('')

      try {
        const dados = await productsApi.list({
          signal: controller.signal,
        })

        if (!controller.signal.aborted) {
          aplicarProdutos(dados)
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
  }, [authenticated, versaoLista, productsApi, aplicarProdutos])

  function alterarCampo(campo, valor) {
    setFormulario((atual) => ({ ...atual, [campo]: valor }))
  }

  async function entrar(evento) {
    evento.preventDefault()
    setOcupado(true)
    setErro('')

    const valorChave = chaveDigitada.trim()

    try {
      await sessionApi.login(valorChave)
      setAuthenticated(true)
      setRestoreError('')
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
    return sessionApi.request(`${API_URL}${caminho}`, {
      method: 'POST',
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

      const resposta = await enviar(caminho, {
        ...formulario,
        nome: formulario.nome.trim(),
      })
      setNovoProduto(
        editandoId === null && Number.isInteger(resposta?.id) ? resposta : null
      )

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
    editandoRef.current = produto.id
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

  async function sair() {
    resetAccess()
    setErro('')
    try {
      await sessionApi.logout()
    } catch {
      setErro(
        'Você saiu deste navegador. O servidor não confirmou o encerramento; o acesso remoto permanece válido até expirar ou a chave ser alterada.'
      )
    }
  }

  function concluirExclusao(id, atualizarLista) {
    setProdutos((atual) => atual.filter((produto) => produto.id !== id))
    setExclusoesAConferir(
      (atual) => new Set([...atual].filter((item) => item !== id))
    )
    if (editandoRef.current === id) limparFormulario()
    setProdutoParaExcluir(null)
    setErro('')
    setMensagem('Produto excluído. Os pedidos antigos foram preservados.')
    if (atualizarLista) setVersaoLista((valor) => valor + 1)
  }

  if (checking || (!authenticated && restoreError)) {
    return (
      <OperationsLayout>
        <OperationNotice
          variant={checking ? 'loading' : 'error'}
          title={
            checking
              ? 'Verificando acesso…'
              : 'Seu acesso está guardado neste navegador.'
          }
        >
          {!checking && (
            <>
              <p>{restoreError}</p>
              <button
                className="ops-button ops-button-primary"
                onClick={() => {
                  setChecking(true)
                  setRestoreAttempt((value) => value + 1)
                }}
              >
                Tentar recuperar acesso
              </button>
              <button className="ops-button ops-button-outline" onClick={sair}>
                Sair deste acesso
              </button>
            </>
          )}
        </OperationNotice>
      </OperationsLayout>
    )
  }

  if (!authenticated) {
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
          Seu acesso será lembrado neste navegador por até 8 horas. Use “Sair”
          ao terminar.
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
      <div
        className={`ops-page-heading${['dashboard', 'estoque', 'cardapio'].includes(area) ? ' is-compact' : ''}`}
      >
        <div>
          <span className="ops-eyebrow">SUPBAR / NO CONTROLE</span>
          <h1>Área do dono</h1>
          <p>Prepare o cardápio e a equipe para a próxima rodada.</p>
        </div>
        <div className="ops-owner-summary" aria-label="Resumo do cardápio">
          <span>
            <strong>{carregandoLista ? '—' : produtos.length}</strong>
            <span>Produtos</span>
          </span>
          <span>
            <strong>
              {carregandoLista
                ? '—'
                : produtos.filter((produto) => produto.disponivel).length}
            </strong>
            <span>Disponíveis</span>
          </span>
        </div>
      </div>
      <nav className="ops-owner-tabs" aria-label="Seções da área do dono">
        <button
          type="button"
          aria-pressed={area === 'dashboard'}
          onClick={() => setArea('dashboard')}
          disabled={ocupado}
        >
          <Icon name="chart" size={18} /> Dashboard
        </button>
        <button
          type="button"
          aria-pressed={area === 'estoque'}
          onClick={() => setArea('estoque')}
          disabled={ocupado}
        >
          <Icon name="glass" size={18} /> Estoque
        </button>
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
        <button
          type="button"
          aria-pressed={area === 'retiradas'}
          onClick={() => setArea('retiradas')}
          disabled={ocupado}
        >
          <Icon name="check" size={18} /> Retiradas
        </button>
      </nav>
      <div hidden={area !== 'cardapio'}>
        <div className="ops-toasts">
          {erro && (
            <OperationNotice
              variant="error"
              title={erro}
              onDismiss={() => setErro('')}
            />
          )}
          {mensagem && (
            <OperationNotice
              variant="success"
              title={mensagem}
              onDismiss={() => setMensagem('')}
            >
              {novoProduto && mensagem === 'Produto cadastrado!' && (
                <button
                  type="button"
                  className="ops-notice-action"
                  onClick={() => {
                    setProdutoFoto(
                      produtos.find((item) => item.id === novoProduto.id) ||
                        novoProduto
                    )
                    setNovoProduto(null)
                  }}
                >
                  Adicionar foto agora
                </button>
              )}
            </OperationNotice>
          )}
        </div>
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
          onDelete={setProdutoParaExcluir}
          onImage={setProdutoFoto}
          pendingDeletions={exclusoesAConferir}
          onRefresh={() => setVersaoLista((valor) => valor + 1)}
        />
      </div>
      {area === 'bartenders' && (
        <BartendersPanel headingLevel={2} service={bartendersApi} />
      )}
      {area === 'retiradas' && (
        <OwnerWithdrawals request={sessionApi.request} />
      )}
      {area === 'estoque' && (
        <OwnerStock request={sessionApi.request} onBusyChange={setOcupado} />
      )}
      {area === 'dashboard' && (
        <Suspense
          fallback={
            <OperationNotice variant="loading" title="Carregando painel…" />
          }
        >
          <OwnerDashboard
            request={sessionApi.request}
            onBusyChange={setOcupado}
          />
        </Suspense>
      )}
      {produtoFoto && (
        <ProductImageDialog
          key={produtoFoto.id}
          product={produtoFoto}
          service={productsApi}
          onProduct={(produto) => {
            setProdutos((atuais) =>
              atuais.map((item) => (item.id === produto.id ? produto : item))
            )
            setProdutoFoto(produto)
          }}
          onList={aplicarProdutos}
          onBusyChange={setOcupado}
          onClose={() => setProdutoFoto(null)}
        />
      )}
      {produtoParaExcluir && (
        <DeleteProductDialog
          key={produtoParaExcluir.id}
          product={produtoParaExcluir}
          service={productsApi}
          needsRecheck={exclusoesAConferir.has(produtoParaExcluir.id)}
          onAttempt={(id) =>
            setExclusoesAConferir((atual) => new Set([...atual, id]))
          }
          onList={aplicarProdutos}
          onSuccess={concluirExclusao}
          onBusyChange={setOcupado}
          onClose={() => setProdutoParaExcluir(null)}
        />
      )}
    </OperationsLayout>
  )
}

export default Dono
