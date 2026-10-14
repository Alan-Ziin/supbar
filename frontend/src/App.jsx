import { useEffect, useState } from 'react'
import MeusPedidos from './MeusPedidos'
import { API_URL } from './api'
import './App.css'

const moeda = (valor) =>
  Number(valor).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })

function categoriaDo(item) {
  const categoria = (item.tipo || 'Outros').trim()
  return /^bebidas?$/i.test(categoria) ? 'Bebidas' : categoria
}

// Compartilha a identificação entre as montagens do StrictMode.
let identificacaoEmAndamento = null

function identificarCliente() {
  const existente = localStorage.getItem('uuid_cliente')

  if (existente) return Promise.resolve(existente)

  if (!identificacaoEmAndamento) {
    identificacaoEmAndamento = fetch(`${API_URL}/clientes`, {
      method: 'POST',
    })
      .then(async (resposta) => {
        const dados = await resposta.json()

        if (!resposta.ok || !dados.uuid) {
          throw new Error('Não foi possível iniciar sua sessão.')
        }

        localStorage.setItem('uuid_cliente', dados.uuid)
        return dados.uuid
      })
      .finally(() => {
        identificacaoEmAndamento = null
      })
  }

  return identificacaoEmAndamento
}

function Icone({ nome, ...props }) {
  const desenhos = {
    estrela: (
      <path d="M12 3v18M3 12h18M6 6l12 12M6 18 18 6" />
    ),
    seta: <path d="M5 12h14m-6-6 6 6-6 6" />,
    sacola: (
      <>
        <path d="M5 7h14l1 13H4L5 7Z" />
        <path d="M9 8V6a3 3 0 0 1 6 0v2" />
      </>
    ),
    pedido: (
      <>
        <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
        <path d="M9 8h6m-6 4h6" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    escudo: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {desenhos[nome]}
    </svg>
  )
}

function ArteProduto({ item }) {
  const combo = /combo/i.test(item.tipo || '')
  const copo = /whisky|gin|vodka|drink|cerveja/i.test(item.nome)

  return (
    <svg
      className="product-art"
      viewBox="0 0 180 160"
      aria-hidden="true"
    >
      <ellipse
        cx="90"
        cy="140"
        rx="46"
        ry="7"
        fill="currentColor"
        opacity=".09"
      />

      {combo ? (
        <>
          <g transform="rotate(-12 68 80)">
            <rect
              x="42" y="34" width="42" height="99"
              rx="11" fill="#111"
            />
            <path d="M47 53h32v55H47z" fill="#999" />
            <path
              d="M52 39h22M51 123h24"
              stroke="#f9f9f9"
              strokeWidth="3"
            />
          </g>
          <g transform="rotate(12 112 85)">
            <rect
              x="95" y="46" width="42" height="92"
              rx="11" fill="#f9f9f9" stroke="#111"
              strokeWidth="2"
            />
            <path d="M100 65h32v48h-32z" fill="#111" />
            <path
              d="m110 78 12 9-12 12"
              fill="none"
              stroke="#999"
              strokeWidth="4"
            />
          </g>
        </>
      ) : copo ? (
        <>
          <path
            d="m53 57 8 78q29 13 58 0l8-78Z"
            fill="#f9f9f9"
            stroke="#111"
            strokeWidth="3"
          />
          <path
            d="m59 86 5 45q26 10 52 0l5-45Z"
            fill="#999"
          />
          <path
            d="m74 77 23 5-5 25-24-5Z"
            fill="#f9f9f9"
            opacity=".75"
          />
          <path
            d="m99 93 17-6 6 18-18 5Z"
            fill="#f9f9f9"
            opacity=".65"
          />
          <ellipse
            cx="90" cy="57" rx="37" ry="7"
            fill="#f9f9f9" stroke="#111" strokeWidth="3"
          />
          <path
            d="m110 58 15-32"
            stroke="#111"
            strokeWidth="4"
          />
          <path
            d="M125 35q-14-24-29-4l17 12Z"
            fill="#d7d7d7"
            stroke="#111"
            strokeWidth="2"
          />
        </>
      ) : (
        <>
          <path
            d="M76 29h28v22c0 10 18 15 18 30v49c0 13-64 13-64 0V81c0-15 18-20 18-30Z"
            fill="#f9f9f9"
            stroke="#111"
            strokeWidth="3"
          />
          <rect
            x="75" y="21" width="30" height="12"
            rx="3" fill="#111"
          />
          <path d="M60 86h60v34H60z" fill="#d7d7d7" />
          <path d="m81 99 9-7 9 7-9 12Z" fill="#111" />
          <path
            d="M68 71v8m0 46v6"
            stroke="#111"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      )}

      <path
        d="m143 36 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"
        fill="#999"
      />
    </svg>
  )
}

function App() {
  const [itens, setItens] = useState([])
  const [carrinho, setCarrinho] = useState({})
  const [categoria, setCategoria] = useState('Todos')
  const [enviando, setEnviando] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erroCardapio, setErroCardapio] = useState('')
  const [clientePronto, setClientePronto] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const [mensagem, setMensagem] = useState('')
  const [sucesso, setSucesso] = useState(false)
  const [versaoPedidos, setVersaoPedidos] = useState(0)

  useEffect(() => {
    let ativo = true

    identificarCliente()
      .then(() => {
        if (ativo) setClientePronto(true)
      })
      .catch(() => {
        if (ativo) {
          setSucesso(false)
          setMensagem(
            'Não foi possível iniciar sua sessão. Atualize a página para tentar novamente.'
          )
        }
      })

    return () => {
      ativo = false
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function carregarCardapio() {
      setCarregando(true)
      setErroCardapio('')

      try {
        const resposta = await fetch(`${API_URL}/cardapio`, {
          signal: controller.signal,
        })

        if (!resposta.ok) throw new Error()

        const dados = await resposta.json()
        if (!Array.isArray(dados)) throw new Error()

        if (!controller.signal.aborted) setItens(dados)
      } catch {
        if (!controller.signal.aborted) {
          setErroCardapio(
            'Não conseguimos carregar o cardápio. Vamos tentar de novo?'
          )
        }
      } finally {
        if (!controller.signal.aborted) setCarregando(false)
      }
    }

    carregarCardapio()
    return () => controller.abort()
  }, [tentativa])

  function adicionar(id) {
    setCarrinho((atual) => ({
      ...atual,
      [id]: Math.min((atual[id] || 0) + 1, 20),
    }))
  }

  function remover(id) {
    setCarrinho((atual) => ({
      ...atual,
      [id]: Math.max((atual[id] || 0) - 1, 0),
    }))
  }

  const selecionados = itens.filter((item) => carrinho[item.id] > 0)

  const total = selecionados.reduce(
    (soma, item) => soma + Number(item.preco) * carrinho[item.id],
    0
  )

  const quantidadeTotal = selecionados.reduce(
    (soma, item) => soma + carrinho[item.id],
    0
  )

  const categorias = ['Todos', ...new Set(itens.map(categoriaDo))]

  const visiveis = categoria === 'Todos'
    ? itens
    : itens.filter((item) => categoriaDo(item) === categoria)

  async function finalizarPedido() {
    if (enviando || quantidadeTotal === 0) return

    const uuid = localStorage.getItem('uuid_cliente')

    if (!uuid) {
      setSucesso(false)
      setMensagem('Atualize a página para iniciar sua sessão.')
      return
    }

    const itensPedido = selecionados.map((item) => ({
      item_id: item.id,
      quantidade: carrinho[item.id],
    }))

    if (itensPedido.length > 20) {
      setSucesso(false)
      setMensagem('Escolha até 20 produtos diferentes por pedido.')
      return
    }

    setEnviando(true)
    setMensagem('')

    try {
      const resposta = await fetch(`${API_URL}/pedido`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uuid_client: uuid,
          itens: itensPedido,
        }),
      })

      const dados = await resposta.json()

      if (resposta.ok) {
        setCarrinho({})
        setSucesso(true)
        setMensagem(
          `Pedido #${dados.pedido_id} criado! Abra Meus pedidos para pagar.`
        )
        setVersaoPedidos((valor) => valor + 1)
      } else {
        setSucesso(false)
        setMensagem(
          typeof dados.detail === 'string'
            ? dados.detail
            : 'Não foi possível enviar o pedido.'
        )
      }
    } catch {
      setSucesso(false)
      setMensagem(
        'Conexão interrompida. Confira Meus pedidos antes de tentar novamente.'
      )
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="supbar-app">
      <div
        className="announcement-bar"
        aria-label="Peça pelo celular e retire no balcão"
      >
        <span>SEU ROLÊ. SUAS ESCOLHAS.</span>
        <Icone nome="estrela" />
        <span>DO CELULAR AO BALCÃO.</span>
        <Icone nome="estrela" />
        <span>SUPBAR — NO SEU RITMO.</span>
      </div>

      <header className="site-header">
        <a
          className="brand"
          href="#inicio"
          aria-label="SUPBAR, início"
        >
          SUP<span className="brand-outline">BAR</span>
          <span className="brand-dot">
            <Icone nome="estrela" />
          </span>
        </a>

        <nav className="header-nav" aria-label="Navegação principal">
          <a href="#cardapio">CARDÁPIO</a>
          <span>NO SEU RITMO.</span>
        </nav>

        <a className="orders-link" href="#meus-pedidos">
          <Icone nome="pedido" />
          Meus pedidos
          <Icone nome="seta" />
        </a>
      </header>

      <main className="customer-main" id="inicio">
        <section className="menu-hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="live-dot" />
              SUPBAR / CARDÁPIO DIGITAL
            </span>

            <h1 id="hero-title">
              SEU ROLÊ.<br />
              <span>SUAS REGRAS.</span>
            </h1>

            <p>
              A próxima rodada começa aqui.<br />
              Escolha, pague e retire no balcão.
            </p>

            <a className="hero-cta" href="#cardapio">
              Bora escolher <Icone nome="seta" />
            </a>
          </div>

          <div className="hero-art" aria-hidden="true">
            <svg className="hero-wire" viewBox="0 0 400 380" fill="none">
              <g
                transform="translate(200 185) rotate(-24)"
                stroke="#eee"
                strokeWidth="1"
                opacity=".5"
              >
                {Array.from({ length: 18 }, (_, indice) => (
                  <ellipse
                    key={indice}
                    rx={40 + indice * 6}
                    ry={130 - indice * 3}
                    transform={`rotate(${indice * 10})`}
                  />
                ))}
              </g>
            </svg>

            <div className="hero-ticket">
              <span>SUPBAR / ACESSO DIGITAL</span>
              <strong>PEÇA.<br />PAGUE.<br />CURTA.</strong>
              <div className="ticket-line" />
              <small>APRESENTE SEU QR NO BALCÃO</small>
              <div className="ticket-barcode" />
              <span className="ticket-id">
                SB — 001 / SEU PRÓXIMO PEDIDO
              </span>
            </div>

            <span className="hero-stamp">
              SUPBAR
              <strong>AFTER<br />HOURS.</strong>
              <span><Icone nome="seta" /></span>
            </span>
          </div>
        </section>

        <div className="how-it-works" aria-label="Como pedir">
          <span><b>01</b> Escolha seus favoritos</span>
          <span><b>02</b> Pague no Mercado Pago</span>
          <span><b>03</b> Mostre o QR no balcão</span>
        </div>

        <div className="menu-layout">
          <section
            className="menu-section"
            id="cardapio"
            aria-labelledby="menu-title"
          >
            <div className="section-heading">
              <div>
                <span className="eyebrow">ESCOLHA SUA RODADA</span>
                <h2 id="menu-title">NO CARDÁPIO.</h2>
              </div>
              <span className="menu-count">{itens.length} opções</span>
            </div>

            <div
              className="category-tabs"
              role="group"
              aria-label="Filtrar por categoria"
            >
              {categorias.map((nome) => (
                <button
                  key={nome}
                  className={
                    nome === categoria
                      ? 'category-button is-active'
                      : 'category-button'
                  }
                  aria-pressed={nome === categoria}
                  onClick={() => setCategoria(nome)}
                >
                  {nome}
                </button>
              ))}
            </div>

            {carregando ? (
              <div className="menu-empty" role="status">
                Preparando o cardápio…
              </div>
            ) : erroCardapio ? (
              <div className="menu-empty" role="alert">
                <p>{erroCardapio}</p>
                <button
                  className="secondary-button"
                  onClick={() => setTentativa((valor) => valor + 1)}
                >
                  Tentar novamente
                </button>
              </div>
            ) : visiveis.length === 0 ? (
              <div className="menu-empty">
                Nenhum produto disponível nesta categoria por enquanto.
              </div>
            ) : (
              <div className="product-grid">
                {visiveis.map((item) => (
                  <article
                    key={item.id}
                    className={
                      carrinho[item.id]
                        ? 'product-card is-selected'
                        : 'product-card'
                    }
                  >
                    <div
                      className={
                        /combo/i.test(item.tipo || '')
                          ? 'product-picture is-combo'
                          : 'product-picture'
                      }
                    >
                      <span className="product-tag">
                        {categoriaDo(item)}
                      </span>

                      <ArteProduto item={item} />

                      {carrinho[item.id] > 0 && (
                        <span
                          className="selected-marker"
                          aria-label="No seu pedido"
                        >
                          <Icone nome="check" />
                        </span>
                      )}
                    </div>

                    <div className="product-details">
                      <h3>{item.nome}</h3>

                      <div className="product-bottom">
                        <strong className="product-price">
                          {moeda(item.preco)}
                        </strong>

                        <div
                          className="quantity-control"
                          aria-label={`Quantidade de ${item.nome}`}
                        >
                          <button
                            aria-label={`Remover uma unidade de ${item.nome}`}
                            onClick={() => remover(item.id)}
                            disabled={enviando || !carrinho[item.id]}
                          >
                            −
                          </button>
                          <span aria-live="polite">
                            {carrinho[item.id] || 0}
                          </span>
                          <button
                            aria-label={`Adicionar uma unidade de ${item.nome}`}
                            onClick={() => adicionar(item.id)}
                            disabled={enviando || carrinho[item.id] >= 20}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <aside className="cart-panel" aria-labelledby="cart-title">
            <div className="cart-heading">
              <span className="cart-icon"><Icone nome="sacola" /></span>
              <h2 id="cart-title">SEU PEDIDO</h2>
              <span className="cart-count">{quantidadeTotal}</span>
            </div>

            <div className="cart-content">
              {selecionados.length === 0 ? (
                <div className="cart-empty">
                  <span>
                    Um bom rolê começa<br />com uma boa escolha.
                  </span>
                  <p>
                    Adicione seus favoritos<br />para montar o pedido.
                  </p>
                </div>
              ) : (
                <ul className="cart-lines">
                  {selecionados.map((item) => (
                    <li key={item.id}>
                      <span className="cart-item-quantity">
                        {carrinho[item.id]}×
                      </span>
                      <span>{item.nome}</span>
                      <strong>
                        {moeda(Number(item.preco) * carrinho[item.id])}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cart-total">
              <span>
                Total do pedido
                <small>
                  {quantidadeTotal}{' '}
                  {quantidadeTotal === 1
                    ? 'item selecionado'
                    : 'itens selecionados'}
                </small>
              </span>
              <strong>{moeda(total)}</strong>
            </div>

            <button
              className="checkout-button"
              onClick={finalizarPedido}
              disabled={
                enviando || quantidadeTotal === 0 || !clientePronto
              }
            >
              {enviando ? 'Enviando pedido…' : 'Criar pedido'}
              <Icone nome="seta" />
            </button>

            <p className="cart-note">
              <Icone nome="escudo" />
              O pagamento é feito na próxima etapa.
            </p>
          </aside>
        </div>

        {mensagem && (
          <div
            className={
              sucesso
                ? 'feedback-message is-success'
                : 'feedback-message'
            }
            role={sucesso ? 'status' : 'alert'}
          >
            {sucesso && <Icone nome="check" />}
            <p>{mensagem}</p>
            {sucesso && (
              <a href="#meus-pedidos">
                Ver pedido <Icone nome="seta" />
              </a>
            )}
          </div>
        )}

        <section
          className="orders-panel"
          id="meus-pedidos"
          aria-label="Meus pedidos"
        >
          <span className="eyebrow">
            DA PRIMEIRA ESCOLHA À RETIRADA
          </span>

          {clientePronto ? (
            <MeusPedidos key={versaoPedidos} />
          ) : (
            <p>Iniciando sua sessão…</p>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <a className="brand" href="#inicio">
          SUP<span className="brand-outline">BAR</span>
          <span className="brand-dot"><Icone nome="estrela" /></span>
        </a>
        <p>DO CELULAR AO BALCÃO. NO SEU RITMO.</p>
        <a href="#inicio">Voltar ao topo ↑</a>
      </footer>
    </div>
  )
}

export default App