import { useCallback, useEffect, useRef, useState } from 'react'
import { API_URL } from '../api'
import { fetchJson } from '../http'
import OperationNotice from './OperationNotice'
import './stock.css'

function CountForm({ product, busy, onSave }) {
  const [quantity, setQuantity] = useState(product.quantidade ?? '')
  const [reason, setReason] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(`/${product.id}/quantidade`, {
          quantidade: Number(quantity),
          versao: product.versao,
          motivo: reason.trim(),
        })
      }}
    >
      <label htmlFor={`stock-count-${product.id}`}>
        Contagem atual (inclui reservado)
      </label>
      <input
        id={`stock-count-${product.id}`}
        type="number"
        inputMode="numeric"
        min={product.reservado}
        max="1000000"
        step="1"
        required
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        disabled={busy}
      />
      <label htmlFor={`stock-reason-${product.id}`}>Motivo da contagem</label>
      <input
        id={`stock-reason-${product.id}`}
        minLength="3"
        maxLength="200"
        required
        placeholder="Ex.: carga inicial ou reposição"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        disabled={busy}
      />
      <button className="ops-button ops-button-primary" disabled={busy}>
        Salvar contagem
      </button>
    </form>
  )
}

function RecipeForm({ product, products, busy, onSave }) {
  const [rows, setRows] = useState(() =>
    product.componentes.length
      ? product.componentes
      : [{ item_id: '', quantidade: 1 }]
  )
  const choices = products.filter(
    (item) => item.tipo !== 'Combos' && item.quantidade !== null
  )
  function change(index, field, value) {
    setRows((previous) =>
      previous.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    )
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(`/${product.id}/composicao`, {
          versao: product.versao,
          componentes: rows.map((row) => ({
            item_id: Number(row.item_id),
            quantidade: Number(row.quantidade),
          })),
        })
      }}
    >
      <p>
        Unidades usadas para montar <strong>um combo</strong>. Cadastre primeiro
        o estoque das bebidas.
      </p>
      {rows.map((row, index) => (
        <fieldset className="stock-recipe-row" key={index} disabled={busy}>
          <legend>Componente {index + 1}</legend>
          <label htmlFor={`stock-component-${product.id}-${index}`}>
            Produto
          </label>
          <select
            id={`stock-component-${product.id}-${index}`}
            value={row.item_id}
            onChange={(event) => change(index, 'item_id', event.target.value)}
            required
          >
            <option value="">Selecione uma bebida ou item</option>
            {row.item_id &&
              !choices.some((item) => item.id === Number(row.item_id)) && (
                <option value={row.item_id}>
                  Indisponível (#{row.item_id}) — substitua
                </option>
              )}
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nome}
              </option>
            ))}
          </select>
          <label htmlFor={`stock-units-${product.id}-${index}`}>
            Unidades por combo
          </label>
          <input
            id={`stock-units-${product.id}-${index}`}
            type="number"
            min="1"
            max="100"
            step="1"
            required
            value={row.quantidade}
            onChange={(event) =>
              change(index, 'quantidade', event.target.value)
            }
          />
          <button
            type="button"
            className="ops-button ops-button-outline"
            disabled={rows.length === 1}
            onClick={() =>
              setRows((previous) => previous.filter((_, i) => i !== index))
            }
          >
            Remover componente {index + 1}
          </button>
        </fieldset>
      ))}
      <div className="stock-actions">
        <button
          type="button"
          className="ops-button ops-button-outline"
          disabled={busy || rows.length >= 20}
          onClick={() =>
            setRows((previous) => [...previous, { item_id: '', quantidade: 1 }])
          }
        >
          Adicionar componente
        </button>
        <button
          className="ops-button ops-button-primary"
          disabled={busy || !choices.length}
        >
          Salvar composição
        </button>
      </div>
    </form>
  )
}

function Pending({ item, busy, onSave }) {
  const [orderId, setOrderId] = useState(item.order_id || '')
  return (
    <form
      className="stock-pending"
      onSubmit={(event) => {
        event.preventDefault()
        onSave('/conciliar', {
          tentativa_id: item.tentativa_id,
          order_id: orderId.trim(),
        })
      }}
    >
      <h4>
        Pedido #{item.pedido_id} · {item.estado}
      </h4>
      {!item.order_id && (
        <p>
          A resposta pode ter se perdido. Localize a cobrança no Mercado Pago
          pela referência abaixo antes de informar o ID.
        </p>
      )}
      <small>Referência: {item.referencia}</small>
      <label htmlFor={`stock-order-${item.tentativa_id}`}>
        ID da order no Mercado Pago
      </label>
      <input
        id={`stock-order-${item.tentativa_id}`}
        value={orderId}
        onChange={(event) => setOrderId(event.target.value)}
        required
        pattern="[A-Za-z0-9_-]{1,50}"
        maxLength="50"
        disabled={busy || Boolean(item.order_id)}
      />
      <button className="ops-button ops-button-outline" disabled={busy}>
        Conferir cobrança
      </button>
    </form>
  )
}

const reasons = {
  contagem_dono: 'Contagem do dono',
  composicao_dono: 'Composição do combo',
  reserva: 'Reserva de pagamento',
  liberacao: 'Reserva liberada',
  venda: 'Venda confirmada',
}
const signed = (value) => (value > 0 ? `+${value}` : String(value))

export default function OwnerStock({ ownerKey, onBusyChange }) {
  const [products, setProducts] = useState(null)
  const [history, setHistory] = useState(null)
  const [pending, setPending] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const inFlight = useRef(false)
  const alive = useRef(false)
  const api = useCallback(
    (path = '', options = {}) =>
      fetchJson(`${API_URL}/dono/estoque${path}`, {
        ...options,
        headers: { 'X-API-Key': ownerKey },
        cache: 'no-store',
      }),
    [ownerKey]
  )

  const load = useCallback(
    async (signal) => {
      setLoading(true)
      try {
        const [items, movements, payments] = await Promise.all([
          api('', { signal }),
          api('/movimentos', { signal }),
          api('/pendencias', { signal }),
        ])
        if (
          !Array.isArray(items) ||
          !Array.isArray(movements.registros) ||
          !Array.isArray(payments)
        )
          throw new Error('Não foi possível ler o estoque.')
        if (!signal?.aborted && alive.current) {
          setProducts(items)
          setHistory(movements)
          setPending(payments)
          setRevision((value) => value + 1)
        }
      } catch (failure) {
        if (!signal?.aborted && alive.current) {
          setProducts(null)
          setError(
            `${failure.message} Atualize os saldos antes de salvar outra alteração.`
          )
        }
      } finally {
        if (!signal?.aborted && alive.current) setLoading(false)
      }
    },
    [api]
  )

  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    const timer = setTimeout(() => load(controller.signal), 0)
    return () => {
      alive.current = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [load])

  async function save(path, body) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    setMessage('')
    try {
      await api(path, { method: 'POST', body })
      if (alive.current)
        setMessage(
          path === '/sincronizar'
            ? 'Conciliação solicitada. Atualize os saldos em alguns instantes.'
            : 'Alteração confirmada. Saldos atualizados.'
        )
    } catch (failure) {
      if (alive.current)
        setError(
          failure.status
            ? failure.message
            : 'Não foi possível confirmar a alteração. Confira os saldos antes de tentar novamente.'
        )
    } finally {
      await load()
      inFlight.current = false
      if (alive.current) setBusy(false)
      onBusyChange(false)
    }
  }

  async function earlier() {
    if (inFlight.current) return
    inFlight.current = true
    setLoading(true)
    try {
      const data = await api(`/movimentos?antes_de=${history.proximo_cursor}`)
      if (alive.current)
        setHistory((previous) => ({
          ...data,
          registros: [...previous.registros, ...data.registros],
        }))
    } catch (failure) {
      if (alive.current) setError(failure.message)
    } finally {
      inFlight.current = false
      if (alive.current) setLoading(false)
    }
  }

  const blocked = busy || loading
  return (
    <section className="owner-stock" aria-labelledby="stock-heading">
      <div className="ops-card-heading">
        <div>
          <span className="ops-eyebrow">CADA UNIDADE CONTA</span>
          <h2 id="stock-heading">Estoque</h2>
          <p>
            Reserve no pagamento. Desconte na venda. Combos usam o estoque das
            bebidas.
          </p>
        </div>
        <div className="stock-actions">
          <button
            className="ops-button ops-button-outline"
            disabled={blocked}
            onClick={() => {
              setError('')
              load()
            }}
          >
            Atualizar saldos
          </button>
          <button
            className="ops-button ops-button-outline"
            disabled={blocked}
            onClick={() => save('/sincronizar')}
          >
            Sincronizar pagamentos
          </button>
        </div>
      </div>
      {loading && (
        <OperationNotice variant="loading" title="Carregando estoque…" />
      )}
      {error && <OperationNotice variant="error" title={error} />}
      {message && <OperationNotice variant="success" title={message} />}
      <p className="stock-help">
        O cliente vê apenas “Últimas unidades!” de 1 a 20 unidades livres.
        Produtos sem contagem e combos sem composição continuam sem controle;
        configure-os antes da festa. A pausa do cardápio continua valendo.
      </p>
      {products?.length === 0 && (
        <OperationNotice title="Cadastre seus produtos na aba Cardápio para configurar o estoque." />
      )}
      <div className="stock-grid">
        {products?.map((product) => (
          <article
            className="ops-card stock-product"
            key={`${product.id}-${revision}`}
          >
            <span className="ops-eyebrow">{product.tipo}</span>
            <h3>{product.nome}</h3>
            <dl>
              {product.tipo !== 'Combos' && (
                <div>
                  <dt>Em estoque</dt>
                  <dd>{product.quantidade ?? 'Não configurado'}</dd>
                </div>
              )}
              {product.tipo !== 'Combos' && (
                <div>
                  <dt>Reservado</dt>
                  <dd>{product.reservado}</dd>
                </div>
              )}
              <div>
                <dt>
                  {product.tipo === 'Combos'
                    ? 'Combos disponíveis'
                    : 'Livre para vender'}
                </dt>
                <dd>{product.livre ?? 'Sem controle'}</dd>
              </div>
            </dl>
            {!product.disponivel && <p>Produto pausado no cardápio.</p>}
            <details>
              <summary>
                {product.tipo === 'Combos'
                  ? 'Configurar composição'
                  : 'Contar ou repor estoque'}
              </summary>
              {product.tipo === 'Combos' ? (
                <RecipeForm
                  product={product}
                  products={products}
                  busy={blocked}
                  onSave={save}
                />
              ) : (
                <CountForm product={product} busy={blocked} onSave={save} />
              )}
            </details>
          </article>
        ))}
      </div>
      <details className="ops-card stock-reconciliation">
        <summary>
          Pagamentos pendentes ({pending.length}
          {pending.length === 100 ? '+' : ''})
        </summary>
        <p>
          Reservas incertas ficam protegidas. O prazo de 6 minutos vale para Pix
          novo; liberar estoque depende da confirmação do cancelamento no
          Mercado Pago.
        </p>
        {pending.map((item) => (
          <Pending
            key={`${item.tentativa_id}-${item.order_id || ''}`}
            item={item}
            busy={blocked}
            onSave={save}
          />
        ))}
        {!pending.length && <p>Nenhum pagamento pendente encontrado.</p>}
      </details>
      <div className="ops-card stock-history">
        <h3>Movimentações</h3>
        {!history?.registros.length && <p>Nenhuma movimentação registrada.</p>}
        <ol>
          {history?.registros.map((item) => (
            <li key={item.id}>
              <strong>
                {item.produto} · {reasons[item.motivo] || item.motivo}
              </strong>
              <span>
                Estoque {signed(item.saldo_delta)} · Reserva{' '}
                {signed(item.reserva_delta)}
                {item.pedido_id ? ` · Pedido #${item.pedido_id}` : ''}
              </span>
              <small>
                Saldo após: {item.saldo_apos ?? 'sem controle'} · Reservado:{' '}
                {item.reservado_apos}
              </small>
              {item.observacao && <small>{item.observacao}</small>}
              <time dateTime={item.criado_em}>
                {new Date(item.criado_em).toLocaleString('pt-BR')}
              </time>
            </li>
          ))}
        </ol>
        {history?.proximo_cursor && (
          <button
            className="ops-button ops-button-outline"
            disabled={blocked}
            onClick={earlier}
          >
            Ver movimentações anteriores
          </button>
        )}
      </div>
    </section>
  )
}
