import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API_URL } from '../api'
import { fetchJson } from '../http'
import { normalizarBusca } from '../cart'
import OperationNotice from './OperationNotice'
import StockCard from './StockCard'
import { Pending } from './StockForms'
import StockHistory from './StockHistory'
import { hora } from './dashboardFormat'
import {
  contarEstados,
  correspondeAoFiltro,
  ordenarPorUrgencia,
} from './stockStatus'
import './stock.css'

const FILTROS_DE_SITUACAO = [
  { chave: '', rotulo: 'Todos', contagem: 'total' },
  { chave: 'esgotado', rotulo: 'Esgotados', contagem: 'esgotado' },
  { chave: 'ultimas', rotulo: 'Últimas unidades', contagem: 'ultimas' },
  { chave: 'sem_controle', rotulo: 'Sem controle', contagem: 'sem_controle' },
  { chave: 'pausado', rotulo: 'Pausados', contagem: 'pausado' },
]

export default function OwnerStock({
  ownerKey,
  onBusyChange,
  request = fetchJson,
}) {
  const [products, setProducts] = useState(null)
  const [search, setSearch] = useState('')
  const [situation, setSituation] = useState('')
  const [type, setType] = useState('')
  const [sort, setSort] = useState('')
  const [updatedAt, setUpdatedAt] = useState(null)
  const [pendingOpen, setPendingOpen] = useState(false)
  const pendingRef = useRef(null)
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
      request(`${API_URL}/dono/estoque${path}`, {
        ...options,
        ...(ownerKey && { headers: { 'X-API-Key': ownerKey } }),
        cache: 'no-store',
      }),
    [ownerKey, request]
  )

  const load = useCallback(
    async (signal) => {
      setLoading(true)
      try {
        const [items, payments] = await Promise.all([
          api('', { signal }),
          api('/pendencias', { signal }),
        ])
        if (!Array.isArray(items) || !Array.isArray(payments))
          throw new Error('Não foi possível ler o estoque.')
        if (!signal?.aborted && alive.current) {
          setProducts(items)
          setPending(payments)
          setRevision((value) => value + 1)
          setUpdatedAt(new Date())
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

  const blocked = busy || loading
  const counts = useMemo(() => contarEstados(products || []), [products])
  const types = useMemo(
    () => [...new Set((products || []).map((product) => product.tipo))],
    [products]
  )
  // Um filtro que deixou de ter itens (depois de repor, por exemplo) sai sozinho.
  const activeSituation = situation && counts[situation] > 0 ? situation : ''
  const activeType = types.includes(type) ? type : ''
  const searched = products?.filter(
    (product) =>
      normalizarBusca(product.nome).includes(normalizarBusca(search)) &&
      (!activeType || product.tipo === activeType) &&
      correspondeAoFiltro(product, activeSituation)
  )
  const visibleProducts =
    sort === 'urgencia' && searched ? ordenarPorUrgencia(searched) : searched
  const grouped = !sort && !activeType && types.length > 1
  const groups = visibleProducts
    ? grouped
      ? types
          .map((name) => ({
            name,
            items: visibleProducts.filter((product) => product.tipo === name),
          }))
          .filter((group) => group.items.length)
      : [{ name: null, items: visibleProducts }]
    : []

  function reviewPending() {
    setPendingOpen(true)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    pendingRef.current?.scrollIntoView({
      behavior: reduce ? 'auto' : 'smooth',
      block: 'start',
    })
  }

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
        <div className="stock-heading-side">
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
          {updatedAt && (
            <span className="stock-updated">
              Atualizado às {hora(updatedAt)}
            </span>
          )}
        </div>
      </div>
      {loading && (
        <OperationNotice variant="loading" title="Carregando estoque…" />
      )}
      {error && <OperationNotice variant="error" title={error} />}
      {message && <OperationNotice variant="success" title={message} />}
      {pending.length > 0 && (
        <section className="stock-alert" aria-label="Aviso de pendências">
          <div>
            <strong>
              {pending.length}
              {pending.length === 100 ? '+' : ''}{' '}
              {pending.length === 1
                ? 'pagamento pendente de conciliação'
                : 'pagamentos pendentes de conciliação'}
            </strong>
            <p>O estoque reservado fica protegido até a confirmação.</p>
          </div>
          <button
            className="ops-button ops-button-outline"
            type="button"
            onClick={reviewPending}
          >
            Revisar pendências
          </button>
        </section>
      )}
      {products?.length === 0 && (
        <OperationNotice title="Cadastre seus produtos na aba Cardápio para configurar o estoque." />
      )}
      {products?.length > 0 && (
        <div className="stock-toolbar">
          <div className="stock-search">
            <label htmlFor="stock-search">Pesquisar no estoque</label>
            <div className="stock-search-controls">
              <input
                id="stock-search"
                type="search"
                placeholder="Digite o nome do produto"
                maxLength="100"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="ops-button ops-button-outline"
                  onClick={() => setSearch('')}
                >
                  Limpar pesquisa
                </button>
              )}
            </div>
          </div>
          <div className="stock-sort">
            <label htmlFor="stock-sort">Ordenar por</label>
            <select
              id="stock-sort"
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              <option value="">Ordem do cardápio</option>
              <option value="urgencia">Mais urgentes primeiro</option>
            </select>
          </div>
          <div
            className="stock-chips"
            role="group"
            aria-label="Filtrar por situação"
          >
            {FILTROS_DE_SITUACAO.filter(
              (filter) => !filter.chave || counts[filter.contagem] > 0
            ).map((filter) => (
              <button
                key={filter.chave || 'todos'}
                type="button"
                className={`stock-chip${
                  filter.chave ? ` is-${filter.chave}` : ''
                }`}
                aria-pressed={activeSituation === filter.chave}
                onClick={() => setSituation(filter.chave)}
              >
                {filter.chave && (
                  <span className="stock-chip-dot" aria-hidden="true" />
                )}
                {filter.rotulo}
                <strong>{counts[filter.contagem]}</strong>
              </button>
            ))}
          </div>
          {types.length > 1 && (
            <div
              className="stock-chips"
              role="group"
              aria-label="Filtrar por tipo"
            >
              <button
                type="button"
                className="stock-chip"
                aria-pressed={!activeType}
                onClick={() => setType('')}
              >
                Todos os tipos
              </button>
              {types.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="stock-chip"
                  aria-pressed={activeType === name}
                  onClick={() => setType(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <p role="status" className="stock-count">
            {visibleProducts.length} de {products.length} produtos
          </p>
          <details className="stock-help">
            <summary>Como o estoque funciona</summary>
            <p>
              O cliente vê apenas “Últimas unidades!” de 1 a 20 unidades livres.
              Produtos sem contagem e combos sem composição continuam sem
              controle; configure-os antes da festa. A pausa do cardápio
              continua valendo.
            </p>
          </details>
        </div>
      )}
      {products?.length > 0 && visibleProducts.length === 0 && (
        <p>
          {search
            ? 'Nenhum produto encontrado. Tente outro nome.'
            : 'Nenhum produto nesses filtros.'}
        </p>
      )}
      {groups.map((group) => (
        <div
          className="stock-group"
          key={group.name ?? 'todos'}
          role={group.name ? 'group' : undefined}
          aria-label={group.name || undefined}
        >
          {group.name && (
            <p className="stock-group-title">
              {group.name} <span>{group.items.length}</span>
            </p>
          )}
          <div className="stock-grid">
            {group.items.map((product) => (
              <StockCard
                key={`${product.id}-${revision}`}
                product={product}
                products={products}
                blocked={blocked}
                onSave={save}
                showType={!group.name}
              />
            ))}
          </div>
        </div>
      ))}
      <details
        className="ops-card stock-reconciliation"
        ref={pendingRef}
        open={pendingOpen}
        onToggle={(event) => setPendingOpen(event.currentTarget.open)}
      >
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
      {products && <StockHistory api={api} refreshVersion={revision} />}
    </section>
  )
}
