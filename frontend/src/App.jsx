import { useCallback, useEffect, useRef, useState } from 'react'
import { EVENT_NAME, identificarCliente, request } from './api'
import {
  alterarQuantidade,
  CART_KEY,
  MAX_UNIDADES_PEDIDO,
  categoriaDo,
  moeda,
  montarPedido,
  normalizarBusca,
  resumoCarrinho,
  sanitizarCarrinho,
} from './cart'
import Icon from './Icon'
import MiraStars from './MiraStars'
import BrandLogo from './BrandLogo'
import ProductArt from './ProductArt'
import Dialog from './Dialog'
import MeusPedidos from './MeusPedidos'
import './App.css'
import './redesign.css'
import './mira.css'
import './sold-out.css'

function readCart() {
  try {
    return sanitizarCarrinho(JSON.parse(localStorage.getItem(CART_KEY)))
  } catch {
    return {}
  }
}

const MARQUEE_TEXTS = [
  'FACILITANDO SEU PEDIDO.',
  'DO CELULAR AO BALCÃO.',
  'SEU PEDIDO. SEU QR. SEU ROLÊ.',
]
const MARQUEE_ITEMS = Array.from({ length: 3 }, () => MARQUEE_TEXTS).flat()

function Quantity({
  value,
  onChange,
  label,
  disabled = false,
  canAdd = true,
  max = MAX_UNIDADES_PEDIDO,
  min = 0,
}) {
  return (
    <div
      className={`quantity-control${value === 0 && min === 0 ? ' is-empty' : ''}`}
    >
      <button
        type="button"
        onClick={() => onChange(-1)}
        disabled={disabled || value <= min}
        aria-label={`Remover uma unidade de ${label}`}
      >
        <Icon name="minus" size={15} />
      </button>
      <span
        key={value}
        className="qty-value"
        aria-live="polite"
        aria-atomic="true"
      >
        {value}
      </span>
      <button
        type="button"
        onClick={() => onChange(1)}
        disabled={disabled || !canAdd || value >= max}
        aria-label={`Adicionar uma unidade de ${label}`}
      >
        <Icon name="plus" size={15} />
      </button>
    </div>
  )
}

function ProductDetails({
  item,
  existing,
  remaining,
  onAdd,
  onClose,
  disabled,
}) {
  const max = Math.max(0, remaining)
  const [qty, setQty] = useState(1)
  return (
    <Dialog
      title="Detalhes do item"
      onClose={onClose}
      className={`product-dialog customer-dialog${item.esgotado ? ' is-sold-out' : ''}`}
    >
      <div className="product-detail-picture">
        <ProductArt item={item} large />
        <span>Imagem ilustrativa</span>
      </div>
      <div className="product-detail-copy">
        <span className="eyebrow">{categoriaDo(item)}</span>
        <h2>{item.nome}</h2>
        <strong className="detail-price">{moeda(item.preco)}</strong>
        {(item.esgotado || item.estoque_baixo) && (
          <span className={`stock-badge${item.esgotado ? ' is-sold-out' : ''}`}>
            {item.esgotado ? 'Esgotado' : 'Últimas unidades!'}
          </span>
        )}
        {item.descricao && <p className="muted">{item.descricao}</p>}
        <div className="detail-pickup">
          <Icon name="location" size={17} /> Retirada no balcão da festa
        </div>
        {existing > 0 && (
          <p className="small muted">
            Você já tem {existing} {existing === 1 ? 'unidade' : 'unidades'} no
            carrinho.
          </p>
        )}
        <div className="product-detail-actions">
          <Quantity
            value={Math.min(qty, max)}
            onChange={(delta) =>
              setQty((value) => Math.max(1, Math.min(max, value + delta)))
            }
            label={item.nome}
            min={1}
            max={max}
            disabled={disabled || max === 0 || item.esgotado}
          />
          <button
            className="button button-primary"
            disabled={disabled || max === 0 || item.esgotado}
            onClick={() => {
              onAdd(item.id, Math.min(qty, max))
              onClose()
            }}
          >
            {item.esgotado ? (
              'Esgotado'
            ) : max === 0 ? (
              'Limite no carrinho'
            ) : (
              <>
                Adicionar · {moeda(item.preco * Math.min(qty, max))}{' '}
                <Icon name="plus" size={17} />
              </>
            )}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

function Cart({
  itens,
  carrinho,
  enviando,
  clientePronto,
  onChange,
  onCheckout,
  onExplore,
  error,
  onRetrySession,
}) {
  const { selecionados, quantidade, total } = resumoCarrinho(itens, carrinho)
  return (
    <div className="cart-inner">
      <div className="cart-title">
        <div>
          <Icon name="bag" />
          <h2>Seu carrinho</h2>
        </div>
        <span>{quantidade}</span>
      </div>
      {quantidade === 0 ? (
        <div className="cart-empty">
          <div className="cart-empty-art">
            <Icon name="bag" size={38} />
            <span className="cart-empty-spark">
              <Icon name="sparkle" size={16} />
            </span>
          </div>
          <h3>Falta só escolher.</h3>
          <p>
            Adicione suas bebidas e combos.
            <br />A próxima rodada começa aqui.
          </p>
          <button className="text-button cart-explore" onClick={onExplore}>
            Explorar cardápio <Icon name="arrow" size={15} />
          </button>
        </div>
      ) : (
        <ul className="cart-lines">
          {selecionados.map((item) => (
            <li key={item.id}>
              <div className="cart-line-name">
                <strong>{item.nome}</strong>
                <span>{moeda(Number(item.preco) * carrinho[item.id])}</span>
              </div>
              <div className="cart-line-actions">
                <span className="muted small">
                  {item.esgotado
                    ? 'Esgotado — remova do carrinho'
                    : `${moeda(item.preco)} / unidade`}
                </span>
                <Quantity
                  value={carrinho[item.id]}
                  onChange={(delta) => onChange(item.id, delta)}
                  label={item.nome}
                  max={carrinho[item.id] + MAX_UNIDADES_PEDIDO - quantidade}
                  disabled={enviando}
                  canAdd={!item.esgotado}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="cart-summary">
        <div>
          <span>Subtotal</span>
          <span>{moeda(total)}</span>
        </div>
        <div className="cart-grand-total">
          <strong>Total</strong>
          <strong>{moeda(total)}</strong>
        </div>
        <p>
          <Icon name="location" size={14} /> Retirada no balcão · sem entrega
        </p>
      </div>
      {error && (
        <div className="cart-session-error" role="alert">
          <p>{error}</p>
          <button className="text-button" onClick={onRetrySession}>
            Tentar novamente
          </button>
        </div>
      )}
      <button
        className="button button-primary cart-checkout"
        onClick={onCheckout}
        disabled={
          enviando ||
          !quantidade ||
          !clientePronto ||
          selecionados.some((item) => item.esgotado)
        }
      >
        {enviando ? (
          <>
            <span className="spinner" /> Criando pedido…
          </>
        ) : (
          <>
            Criar pedido <Icon name="arrow" />
          </>
        )}
      </button>
      <p className="cart-payment-note">
        Até {MAX_UNIDADES_PEDIDO} unidades por pedido, somando bebidas e combos.
      </p>
      <p className="cart-payment-note">
        <Icon name="shield" size={14} /> Você paga na próxima etapa, pelo
        Mercado Pago.
      </p>
    </div>
  )
}

export default function App() {
  const [itens, setItens] = useState([])
  const [carrinho, setCarrinho] = useState(readCart)
  const [categoria, setCategoria] = useState('Todos')
  const [busca, setBusca] = useState('')
  const [view, setView] = useState(() => {
    try {
      return location.hash === '#pedidos' ||
        localStorage.getItem('supbar.aba.v1') === 'pedidos'
        ? 'pedidos'
        : 'cardapio'
    } catch {
      return 'cardapio'
    }
  })
  const [enviando, setEnviando] = useState(false)
  const enviandoRef = useRef(false)
  const [carregando, setCarregando] = useState(true)
  const [erroCardapio, setErroCardapio] = useState('')
  const [clientePronto, setClientePronto] = useState(false)
  const [erroSessao, setErroSessao] = useState('')
  const [tentativa, setTentativa] = useState(0)
  const [sessaoTentativa, setSessaoTentativa] = useState(0)
  const [mensagem, setMensagem] = useState(null)
  const [versaoPedidos, setVersaoPedidos] = useState(0)
  const [paidCount, setPaidCount] = useState(0)
  const [cartOpen, setCartOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [motionPaused, setMotionPaused] = useState(false)
  const olharFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(olharFrame.current), [])
  function olharParaPonteiro(event) {
    if (
      motionPaused ||
      event.pointerType !== 'mouse' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const alvo = event.currentTarget
    const { clientX, clientY } = event
    cancelAnimationFrame(olharFrame.current)
    olharFrame.current = requestAnimationFrame(() => {
      const caixa = alvo.getBoundingClientRect()
      const x = ((clientX - caixa.left) / caixa.width) * 2 - 1
      const y = ((clientY - caixa.top) / caixa.height) * 2 - 1
      alvo.style.setProperty('--ex', x.toFixed(3))
      alvo.style.setProperty('--ey', y.toFixed(3))
    })
  }
  function desviarOlhar(event) {
    const alvo = event.currentTarget
    cancelAnimationFrame(olharFrame.current)
    alvo.style.setProperty('--ex', '0')
    alvo.style.setProperty('--ey', '0')
  }
  const [detalhe, setDetalhe] = useState(null)
  const searchRef = useRef(null)
  const menuTitleRef = useRef(null)

  useEffect(() => {
    let ativo = true
    identificarCliente()
      .then(() => {
        if (ativo) {
          setClientePronto(true)
          setErroSessao('')
        }
      })
      .catch((error) => {
        if (ativo) setErroSessao(error.message)
      })
    return () => {
      ativo = false
    }
  }, [sessaoTentativa])

  useEffect(() => {
    const controller = new AbortController()
    let emAndamento = false
    async function carregar(inicial = false) {
      if (emAndamento) return
      emAndamento = true
      if (inicial) {
        setCarregando(true)
        setErroCardapio('')
      }
      try {
        const dados = await request('/cardapio', { signal: controller.signal })
        if (
          !Array.isArray(dados) ||
          dados.some(
            (item) =>
              !Number.isFinite(Number(item.preco)) || Number(item.preco) < 0
          )
        )
          throw new Error('Não foi possível ler o cardápio.')
        if (!controller.signal.aborted) {
          setItens(dados)
          setCarrinho((atual) =>
            Object.fromEntries(
              Object.entries(atual).filter(([id]) =>
                dados.some((item) => String(item.id) === id)
              )
            )
          )
        }
      } catch (error) {
        if (!controller.signal.aborted && inicial)
          setErroCardapio(error.message)
      } finally {
        emAndamento = false
        if (!controller.signal.aborted) setCarregando(false)
      }
    }
    carregar(true)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') carregar()
    }, 30000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [tentativa])

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(carrinho))
    } catch {
      /* O carrinho continua disponível durante esta visita. */
    }
  }, [carrinho])
  useEffect(() => {
    try {
      localStorage.setItem('supbar.aba.v1', view)
    } catch {
      /* Navegação ainda funciona sem persistência. */
    }
  }, [view])
  useEffect(() => {
    if (!mensagem) return
    const timer = setTimeout(
      () => setMensagem(null),
      mensagem.error ? 12000 : 5000
    )
    return () => clearTimeout(timer)
  }, [mensagem])
  const onCounts = useCallback((value) => setPaidCount(value), [])

  function navigate(next) {
    setView(next)
    setCartOpen(false)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
  function alterar(id, delta) {
    if (delta > 0 && itens.find((item) => item.id === id)?.esgotado) return
    if (delta > 0 && quantidade + delta > MAX_UNIDADES_PEDIDO) {
      setMensagem({
        text: `Você pode escolher até ${MAX_UNIDADES_PEDIDO} unidades no total por pedido.`,
        error: true,
      })
      return
    }
    setCarrinho((atual) => alterarQuantidade(atual, id, delta))
  }
  const { selecionados, quantidade, total } = resumoCarrinho(itens, carrinho)
  const extras = [...new Set(itens.map(categoriaDo))].filter(
    (value) => !['Bebidas', 'Combos'].includes(value)
  )
  const categorias = ['Todos', 'Bebidas', 'Combos', ...extras]
  const termo = normalizarBusca(busca)
  const visiveis = itens.filter(
    (item) =>
      (categoria === 'Todos' || categoriaDo(item) === categoria) &&
      (!termo ||
        normalizarBusca(`${item.nome} ${item.descricao || ''}`).includes(termo))
  )

  async function finalizarPedido() {
    if (enviandoRef.current || !quantidade) return
    const uuid = localStorage.getItem('uuid_cliente')
    if (!uuid) {
      setMensagem({
        text: 'Sua sessão ainda está sendo iniciada. Tente novamente em instantes.',
        error: true,
      })
      return
    }
    enviandoRef.current = true
    setEnviando(true)
    try {
      const dados = await request('/pedido', {
        method: 'POST',
        body: montarPedido(uuid, selecionados, carrinho),
      })
      if (!dados.pedido_id)
        throw new Error('Confira seus pedidos antes de tentar novamente.')
      setCarrinho({})
      localStorage.setItem('supbar.ultimo_pedido', String(dados.pedido_id))
      setVersaoPedidos((value) => value + 1)
      navigate('pedidos')
      setMensagem({
        text: `Pedido #${dados.pedido_id} criado. Agora é só finalizar o pagamento.`,
        error: false,
      })
    } catch (error) {
      setMensagem({
        text: error.status
          ? error.message
          : 'A conexão foi interrompida. Confira seus pedidos antes de enviar novamente.',
        error: true,
      })
    } finally {
      enviandoRef.current = false
      setEnviando(false)
    }
  }

  const cartProps = {
    itens,
    carrinho,
    enviando,
    clientePronto,
    onChange: alterar,
    onCheckout: finalizarPedido,
    onExplore: () => {
      setCartOpen(false)
      navigate('cardapio')
    },
    error: erroSessao,
    onRetrySession: () => setSessaoTentativa((value) => value + 1),
  }
  return (
    <div className="supbar-app" data-motion-paused={motionPaused || undefined}>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <div className="announcement-bar">
        <span className="marquee-copy">{MARQUEE_TEXTS.join(' ')}</span>
        <div className="marquee-track" aria-hidden="true">
          {[0, 1].map((copy) => (
            <div className="marquee-group" key={copy} aria-hidden={copy === 1}>
              {MARQUEE_ITEMS.map((texto, i) => (
                <span key={i}>
                  {texto}
                  <i className="announcement-divider" aria-hidden="true">
                    ✳
                  </i>
                </span>
              ))}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="motion-toggle"
          aria-label={motionPaused ? 'Retomar animações' : 'Pausar animações'}
          aria-pressed={motionPaused}
          onClick={() => setMotionPaused((value) => !value)}
        >
          <Icon name={motionPaused ? 'play' : 'pause'} size={16} />
        </button>
      </div>
      <header className="site-header">
        <div className="header-inner">
          <button
            className="brand"
            aria-label="SupBar, início"
            onClick={() => navigate('cardapio')}
          >
            <BrandLogo />
          </button>
          <nav className="header-nav" aria-label="Navegação principal">
            <button
              className={view === 'cardapio' ? 'is-active' : ''}
              onClick={() => navigate('cardapio')}
            >
              Cardápio
            </button>
            <button
              className={view === 'pedidos' ? 'is-active' : ''}
              onClick={() => navigate('pedidos')}
            >
              Meus pedidos
              {paidCount > 0 && <span className="nav-count">{paidCount}</span>}
            </button>
          </nav>
          <button
            className="header-cart"
            onClick={() => setCartOpen(true)}
            aria-label={`Abrir carrinho, ${quantidade} itens`}
          >
            <Icon name="bag" />
            <span>Carrinho</span>
            <b key={quantidade}>{quantidade}</b>
          </button>
        </div>
      </header>
      <main id="conteudo" className="customer-main">
        <div hidden={view !== 'cardapio'}>
          <section
            className="hero-section"
            aria-label="SupBar, cardápio digital"
          >
            <div
              className="hero-image-wrap"
              onPointerMove={olharParaPonteiro}
              onPointerLeave={desviarOlhar}
            >
              <MiraStars />
              <div className="hero-content">
                <span className="hero-chip">
                  <span className="subtle-dot" />
                  {EVENT_NAME}
                </span>
                <h1 className="hero-title">
                  <span className="hero-line">
                    <span>Sua próxima</span>
                  </span>
                  <span className="hero-line">
                    <span>
                      rodada <em>começa</em>
                    </span>
                  </span>
                  <span className="hero-line">
                    <span>aqui.</span>
                  </span>
                </h1>
                <p className="hero-sub">Escolha, pague e retire no balcão.</p>
                <button
                  type="button"
                  className="hero-menu-button"
                  onClick={() => {
                    menuTitleRef.current?.focus({ preventScroll: true })
                    menuTitleRef.current?.scrollIntoView({ block: 'start' })
                  }}
                >
                  Ver cardápio <Icon name="arrow" size={18} />
                </button>
              </div>
            </div>
          </section>
          <div className="menu-layout">
            <section className="menu-section" aria-labelledby="menu-title">
              <div className="section-heading">
                <div>
                  <h2 id="menu-title" ref={menuTitleRef} tabIndex={-1}>
                    FAÇA SEU PEDIDO.
                  </h2>
                  <span className="menu-count">
                    {carregando
                      ? 'Carregando…'
                      : `${itens.length} ${itens.length === 1 ? 'opção' : 'opções'}`}
                  </span>
                </div>
                <button
                  type="button"
                  className="menu-help-button"
                  aria-haspopup="dialog"
                  onClick={() => setHelpOpen(true)}
                >
                  <Icon name="info" size={17} /> Como pedir
                </button>
              </div>
              <div className="menu-toolbar">
                <div
                  className="category-tabs"
                  role="group"
                  aria-label="Filtrar por categoria"
                >
                  {categorias.map((nome) => (
                    <button
                      key={nome}
                      className={`category-button${categoria === nome ? ' is-active' : ''}`}
                      onClick={() => setCategoria(nome)}
                      aria-pressed={categoria === nome}
                    >
                      {nome}
                      {nome !== 'Todos' && (
                        <span>
                          {
                            itens.filter((item) => categoriaDo(item) === nome)
                              .length
                          }
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <div className="search-box">
                  <Icon name="search" size={18} />
                  <input
                    ref={searchRef}
                    aria-label="Buscar bebida ou combo"
                    placeholder="Buscar no cardápio"
                    value={busca}
                    onChange={(event) => setBusca(event.target.value)}
                    type="search"
                  />
                  {busca && (
                    <button
                      className="search-clear"
                      aria-label="Limpar busca"
                      onClick={() => {
                        setBusca('')
                        searchRef.current?.focus()
                      }}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  )}
                </div>
              </div>
              {carregando ? (
                <div
                  className="product-grid menu-skeleton"
                  role="status"
                  aria-label="Carregando cardápio"
                >
                  {[0, 1, 2, 3].map((id) => (
                    <div className="product-skeleton" key={id}>
                      <div>
                        <i />
                        <i />
                        <i />
                      </div>
                      <span />
                    </div>
                  ))}
                </div>
              ) : erroCardapio ? (
                <div className="menu-state" role="alert">
                  <Icon name="info" size={28} />
                  <h3>Uma pausa rápida por aqui.</h3>
                  <p>{erroCardapio}</p>
                  <button
                    className="button button-primary"
                    onClick={() => setTentativa((value) => value + 1)}
                  >
                    Tentar novamente <Icon name="refresh" size={17} />
                  </button>
                </div>
              ) : visiveis.length === 0 ? (
                <div className="menu-state">
                  <Icon name={busca ? 'search' : 'glass'} size={28} />
                  <h3>
                    {busca
                      ? 'Não encontramos esse item.'
                      : categoria === 'Combos'
                        ? 'Os combos chegam por aqui.'
                        : 'O cardápio está sendo preparado.'}
                  </h3>
                  <p>
                    {busca
                      ? 'Tente outro nome ou confira as outras categorias.'
                      : categoria === 'Combos'
                        ? 'Nenhum combo está disponível neste momento. Que tal escolher uma bebida?'
                        : 'Quando os itens estiverem disponíveis, eles aparecerão aqui.'}
                  </p>
                  {(busca || categoria !== 'Todos') && (
                    <button
                      className="button button-outline"
                      onClick={() => {
                        setBusca('')
                        setCategoria('Todos')
                      }}
                    >
                      Ver todo o cardápio <Icon name="arrow" size={17} />
                    </button>
                  )}
                </div>
              ) : (
                <div className="product-grid">
                  {visiveis.map((item, index) => (
                    <article
                      className={`product-card${carrinho[item.id] ? ' is-selected' : ''}${item.esgotado ? ' is-sold-out' : ''}`}
                      key={item.id}
                      style={{ '--i': Math.min(index, 8) }}
                    >
                      <button
                        className="product-summary"
                        onClick={() => setDetalhe(item)}
                        aria-label={`Ver detalhes de ${item.nome}`}
                        aria-describedby={
                          item.esgotado || item.estoque_baixo
                            ? `stock-status-${item.id}`
                            : undefined
                        }
                      >
                        <div className="product-copy">
                          <span className="product-category">
                            {categoriaDo(item)}
                          </span>
                          <h3>{item.nome}</h3>
                          {item.descricao && <p>{item.descricao}</p>}
                          <span className="product-unit">
                            Retirada no balcão
                          </span>
                          {(item.esgotado || item.estoque_baixo) && (
                            <span
                              id={`stock-status-${item.id}`}
                              className={`stock-badge${item.esgotado ? ' is-sold-out' : ''}`}
                            >
                              {item.esgotado ? 'Esgotado' : 'Últimas unidades!'}
                            </span>
                          )}
                        </div>
                        <div className="product-picture">
                          <ProductArt item={item} />
                          {carrinho[item.id] > 0 && (
                            <span className="selected-marker">
                              <Icon name="check" size={12} />
                            </span>
                          )}
                        </div>
                      </button>
                      <div className="product-bottom">
                        <strong className="product-price">
                          {moeda(item.preco)}
                        </strong>
                        <Quantity
                          value={carrinho[item.id] || 0}
                          onChange={(delta) => alterar(item.id, delta)}
                          label={item.nome}
                          max={
                            (carrinho[item.id] || 0) +
                            MAX_UNIDADES_PEDIDO -
                            quantidade
                          }
                          disabled={enviando}
                          canAdd={!item.esgotado}
                        />
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <p className="catalog-footnote">
                Imagens ilustrativas. Os itens e valores são os disponíveis no
                cardápio.
              </p>
            </section>
            <aside className="cart-panel" aria-label="Resumo do carrinho">
              <Cart {...cartProps} />
            </aside>
          </div>
        </div>
        <section
          hidden={view !== 'pedidos'}
          className="orders-page"
          aria-label="Meus pedidos"
        >
          {clientePronto ? (
            <MeusPedidos
              key={versaoPedidos}
              onExplore={() => navigate('cardapio')}
              onCounts={onCounts}
            />
          ) : (
            <div className="orders-loading" role="status">
              <span className="spinner" />
              <p>{erroSessao || 'Preparando sua sessão…'}</p>
              {erroSessao && (
                <button
                  className="button button-outline"
                  onClick={() => setSessaoTentativa((value) => value + 1)}
                >
                  Tentar novamente
                </button>
              )}
            </div>
          )}
        </section>
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-top">
            <button
              className="brand footer-brand"
              onClick={() => navigate('cardapio')}
              aria-label="SupBar, voltar ao cardápio"
            >
              <BrandLogo loading="lazy" />
            </button>
            <p>Todos os direitos reservados.</p>
          </div>
          <p className="footer-mega" aria-hidden="true">
            <span>Seu pedido.</span> <span>Seu QR.</span> <span>Seu rolê.</span>
          </p>
          <div className="footer-bottom">
            <span>
              © {new Date().getFullYear()} SUPPLYUS · Website by Alan Sales
            </span>
            <span>Pagamento processado pelo Mercado Pago.</span>
          </div>
        </div>
      </footer>
      <nav className="mobile-nav" aria-label="Navegação no celular">
        <button
          className={view === 'cardapio' ? 'is-active' : ''}
          onClick={() => navigate('cardapio')}
          aria-current={view === 'cardapio' ? 'page' : undefined}
        >
          <Icon name="glass" />
          <span>Cardápio</span>
        </button>
        <button
          className={view === 'pedidos' ? 'is-active' : ''}
          onClick={() => navigate('pedidos')}
          aria-current={view === 'pedidos' ? 'page' : undefined}
        >
          <span className="mobile-order-icon">
            <Icon name="receipt" />
            {paidCount > 0 && <b>{paidCount}</b>}
          </span>
          <span>Pedidos</span>
        </button>
      </nav>
      {view === 'cardapio' && quantidade > 0 && (
        <button className="mobile-cart-bar" onClick={() => setCartOpen(true)}>
          <span className="mobile-cart-qty">{quantidade}</span>
          <span>Ver carrinho</span>
          <strong>{moeda(total)}</strong>
          <Icon name="arrow" size={18} />
        </button>
      )}
      {helpOpen && (
        <Dialog
          title="Como pedir"
          className="menu-help-dialog customer-dialog"
          onClose={() => setHelpOpen(false)}
        >
          <div className="menu-help-content">
            <h2>Seu pedido em 3 passos.</h2>
            <ol className="menu-help-steps">
              <li>
                <span className="menu-help-number" aria-hidden="true">
                  01
                </span>
                <div>
                  <h3>Escolha seus itens</h3>
                  <p>
                    Veja as bebidas e combos. Toque em + para adicionar ao
                    carrinho e em − para diminuir a quantidade.
                  </p>
                </div>
              </li>
              <li>
                <span className="menu-help-number" aria-hidden="true">
                  02
                </span>
                <div>
                  <h3>Confira e pague</h3>
                  <p>
                    Abra o carrinho, confira os itens e toque em Criar pedido.
                    Em Pedidos, toque em Pagar pedido para pagar pelo Mercado
                    Pago.
                  </p>
                </div>
              </li>
              <li>
                <span className="menu-help-number" aria-hidden="true">
                  03
                </span>
                <div>
                  <h3>Retire no balcão</h3>
                  <p>
                    Depois de pagar, volte à aba Pedidos. Quando o pagamento for
                    confirmado, mostre o QR de retirada no balcão. Toque em
                    Ampliar QR Code para facilitar a leitura.
                  </p>
                </div>
              </li>
            </ol>
            <button
              type="button"
              className="button button-primary"
              onClick={() => setHelpOpen(false)}
            >
              Entendi <Icon name="check" size={18} />
            </button>
          </div>
        </Dialog>
      )}
      {cartOpen && (
        <Dialog
          title="Seu carrinho"
          onClose={() => setCartOpen(false)}
          className="cart-dialog customer-dialog"
        >
          <Cart {...cartProps} />
        </Dialog>
      )}
      {detalhe && (
        <ProductDetails
          item={
            itens.find((item) => item.id === detalhe.id) || {
              ...detalhe,
              esgotado: true,
            }
          }
          existing={carrinho[detalhe.id] || 0}
          remaining={MAX_UNIDADES_PEDIDO - quantidade}
          onAdd={alterar}
          onClose={() => setDetalhe(null)}
          disabled={enviando}
        />
      )}
      {mensagem && (
        <div
          className={`toast${mensagem.error ? ' toast-error' : ''}`}
          role={mensagem.error ? 'alert' : 'status'}
        >
          <Icon name={mensagem.error ? 'info' : 'check'} size={19} />
          <p>{mensagem.text}</p>
          {mensagem.error && (
            <button
              className="text-button"
              onClick={() => {
                navigate('pedidos')
                setMensagem(null)
              }}
            >
              Ver pedidos
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Fechar mensagem"
            onClick={() => setMensagem(null)}
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      )}
    </div>
  )
}
