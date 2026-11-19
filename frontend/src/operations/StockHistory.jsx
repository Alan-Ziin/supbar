import { useEffect, useRef, useState } from 'react'
import OperationNotice from './OperationNotice'

const kinds = {
  contagem_dono: 'Contagem do dono',
  composicao_dono: 'Composição do combo',
  reserva: 'Reserva de pagamento',
  liberacao: 'Reserva liberada',
  venda: 'Venda confirmada',
}
const signed = (value) => (value > 0 ? `+${value}` : String(value))

function pathFor(filters, cursor) {
  const params = new URLSearchParams()
  if (filters.product) params.set('produto', filters.product)
  if (filters.kind) params.set('tipo', filters.kind)
  if (cursor) params.set('antes_de', cursor)
  return `/movimentos${params.size ? `?${params}` : ''}`
}

export default function StockHistory({ api, refreshVersion }) {
  const [product, setProduct] = useState('')
  const [kind, setKind] = useState('')
  const [filters, setFilters] = useState({ product: '', kind: '' })
  const [history, setHistory] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const request = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    request.current?.abort()
    request.current = controller
    async function load() {
      setLoading(true)
      setHistory(null)
      setError('')
      try {
        const data = await api(pathFor(filters), { signal: controller.signal })
        if (!Array.isArray(data.registros))
          throw new Error('Não foi possível ler as movimentações.')
        if (!controller.signal.aborted) setHistory(data)
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
        if (request.current === controller) request.current = null
      }
    }
    load()
    return () => {
      controller.abort()
      request.current?.abort()
    }
  }, [api, filters, refreshVersion])

  async function earlier() {
    if (request.current || !history?.proximo_cursor) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      const data = await api(pathFor(filters, history.proximo_cursor), {
        signal: controller.signal,
      })
      if (!Array.isArray(data.registros))
        throw new Error('Não foi possível ler as movimentações.')
      if (!controller.signal.aborted)
        setHistory((previous) => ({
          ...data,
          registros: [...previous.registros, ...data.registros],
        }))
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
      if (request.current === controller) request.current = null
    }
  }

  function clear() {
    setProduct('')
    setKind('')
    setFilters({ product: '', kind: '' })
  }

  const filtered = Boolean(filters.product || filters.kind)
  return (
    <section
      className="ops-card stock-history"
      aria-labelledby="stock-history-heading"
      aria-busy={loading}
    >
      <h3 id="stock-history-heading">Movimentações</h3>
      <form
        className="stock-history-filters"
        aria-label="Filtros das movimentações"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters({ product: product.trim(), kind })
        }}
      >
        <div>
          <label htmlFor="stock-history-product">
            Produto nas movimentações
          </label>
          <input
            id="stock-history-product"
            type="search"
            maxLength="100"
            placeholder="Ex.: água ou vodka"
            value={product}
            onChange={(event) => setProduct(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="stock-history-kind">Tipo de movimentação</label>
          <select
            id="stock-history-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="">Todos os tipos</option>
            {Object.entries(kinds).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="stock-actions">
          <button className="ops-button ops-button-primary">
            Filtrar movimentações
          </button>
          <button
            type="button"
            className="ops-button ops-button-outline"
            onClick={clear}
          >
            Limpar filtros
          </button>
        </div>
      </form>
      {filtered && (
        <p className="stock-filter-summary">
          Exibindo{' '}
          {filters.kind ? kinds[filters.kind].toLowerCase() : 'todos os tipos'}
          {filters.product ? ` para “${filters.product}”` : ''}.
        </p>
      )}
      {loading && (
        <OperationNotice variant="loading" title="Carregando movimentações…" />
      )}
      {error && (
        <OperationNotice variant="error" title={error}>
          <button
            className="ops-button ops-button-outline"
            type="button"
            onClick={() => setFilters((previous) => ({ ...previous }))}
          >
            Tentar novamente
          </button>
        </OperationNotice>
      )}
      {!loading && history?.registros.length === 0 && (
        <p role="status">
          {filtered
            ? 'Nenhuma movimentação encontrada para esses filtros.'
            : 'Nenhuma movimentação registrada.'}
        </p>
      )}
      <ol aria-label="Histórico de movimentações">
        {history?.registros.map((item) => (
          <li key={item.id}>
            <span className="stock-movement-kind" data-kind={item.motivo}>
              <span className="stock-movement-square" aria-hidden="true" />
              {kinds[item.motivo] || item.motivo}
            </span>
            <strong>{item.produto}</strong>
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
          disabled={loading}
          onClick={earlier}
        >
          Ver movimentações anteriores
        </button>
      )}
    </section>
  )
}
