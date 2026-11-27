import { useEffect, useRef, useState } from 'react'
import { API_URL } from '../api'
import { moeda } from '../cart'
import Dialog from '../Dialog'
import Icon from '../Icon'
import OperationNotice from './OperationNotice'
import './dashboard.css'

const estados = {
  agendada: 'Agendada',
  em_andamento: 'Em andamento',
  encerrada: 'Encerrada',
  cancelada: 'Cancelada',
}
const meios = {
  pix: 'Pix',
  cartao: 'Cartão',
  apple_pay: 'Apple Pay',
  nao_informado: 'Não informado / legado',
}
const dataHora = (value) =>
  new Date(value).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
const hora = (value) =>
  new Date(value).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })

function dataLocal(value) {
  const data = new Date(value)
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}

function FestaDialog({ action, onClose, onSave, busy }) {
  const festa = action.festa
  const [nome, setNome] = useState(festa?.nome || '')
  const [modo, setModo] = useState(festa ? 'data' : 'agora')
  const [inicio, setInicio] = useState(festa ? dataLocal(festa.inicio_em) : '')
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const frozenBody = useRef(null)
  const kind = action.kind
  const title = {
    create: 'Nova festa',
    edit: 'Editar agendamento',
    finish: 'Encerrar festa',
    cancel: 'Cancelar agendamento',
  }[kind]
  async function submit(event) {
    event.preventDefault()
    let body = frozenBody.current
    if (!body) {
      body =
        kind === 'create' || kind === 'edit'
          ? {
              nome: nome.trim(),
              inicio_em:
                modo === 'agora' ? null : new Date(inicio).toISOString(),
              ...(kind === 'create'
                ? { id: action.id }
                : { versao: festa.versao }),
            }
          : undefined
    }
    setError('')
    try {
      await onSave(action, body)
    } catch (failure) {
      setError(failure.message)
      if (!failure.status || failure.status >= 500) {
        frozenBody.current = body
        setUncertain(true)
      }
    }
  }
  return (
    <Dialog
      title={title}
      className="staff-dialog dash-dialog"
      onClose={() => !busy && onClose()}
      closeDisabled={busy}
    >
      <h2>{title}.</h2>
      <form onSubmit={submit}>
        {kind === 'create' || kind === 'edit' ? (
          <>
            <fieldset disabled={busy || uncertain}>
              <label>
                Nome da festa
                <input
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Ex.: Festa de sábado"
                />
              </label>
              {kind === 'create' && (
                <div
                  className="dash-start-options"
                  role="group"
                  aria-label="Quando começar a contar"
                >
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    aria-pressed={modo === 'agora'}
                    onClick={() => setModo('agora')}
                  >
                    Começar agora
                  </button>
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    aria-pressed={modo === 'data'}
                    onClick={() => setModo('data')}
                  >
                    Escolher data
                  </button>
                </div>
              )}
              {modo === 'data' && (
                <label>
                  Data e hora de início
                  <input
                    type="datetime-local"
                    value={inicio}
                    onChange={(e) => setInicio(e.target.value)}
                    required
                  />
                </label>
              )}
            </fieldset>
            <p>
              Os horários usam o fuso deste aparelho. Uma data passada inclui os
              pagamentos confirmados desde aquele momento. Uma data futura
              agenda o início automático.
            </p>
          </>
        ) : (
          <>
            <p className="dash-event-name">{festa.nome}</p>
            <p>
              {kind === 'finish'
                ? 'A contagem desta festa termina agora e fica no histórico. Pagamentos confirmados depois do encerramento não entram neste período. Os pedidos e as retiradas continuam funcionando.'
                : 'O agendamento ficará cancelado no histórico, sem iniciar a contagem. Os pedidos e pagamentos continuam funcionando.'}
            </p>
          </>
        )}
        {error && <OperationNotice variant="error" title={error} />}
        {uncertain && (
          <p>
            Os dados desta tentativa foram mantidos. Ao tentar novamente, a
            mesma identificação será usada para conferir ou concluir a operação.
          </p>
        )}
        <div className="staff-dialog-actions">
          <button
            className="ops-button ops-button-outline"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Voltar
          </button>
          <button
            className="ops-button ops-button-primary"
            disabled={
              busy || ((kind === 'create' || kind === 'edit') && !nome.trim())
            }
          >
            {busy
              ? 'Conferindo…'
              : uncertain
                ? 'Conferir e tentar novamente'
                : {
                    create:
                      modo === 'agora' ? 'Iniciar festa' : 'Salvar período',
                    edit: 'Salvar agendamento',
                    finish: 'Confirmar encerramento',
                    cancel: 'Confirmar cancelamento',
                  }[kind]}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function Grafico({ pontos }) {
  const maior = Math.max(...pontos.map((p) => Number(p.total)), 1)
  const largura = 720 / pontos.length
  return (
    <div className="dash-chart">
      <svg
        viewBox="0 0 760 210"
        role="img"
        aria-label="Evolução das vendas confirmadas ao longo da festa"
      >
        <title>
          Vendas por intervalo. Os valores completos estão na tabela abaixo.
        </title>
        {[30, 100, 170].map((y) => (
          <line
            key={y}
            x1="20"
            y1={y}
            x2="740"
            y2={y}
            stroke="currentColor"
            opacity="0.15"
          />
        ))}
        {pontos.map((p, i) => {
          const altura = (Number(p.total) / maior) * 160
          return (
            <rect
              key={p.inicio_em}
              x={20 + i * largura + 2}
              y={180 - altura}
              width={Math.max(1, largura - 4)}
              height={altura}
              fill="currentColor"
            >
              <title>
                {dataHora(p.inicio_em)}: {moeda(p.total)}, {p.pedidos} pedidos
              </title>
            </rect>
          )
        })}
        <line x1="20" y1="180" x2="740" y2="180" stroke="currentColor" />
      </svg>
      <div className="dash-chart-labels">
        <span>{dataHora(pontos[0].inicio_em)}</span>
        <span>{dataHora(pontos.at(-1).fim_em)}</span>
      </div>
      <details>
        <summary>Ver vendas por horário</summary>
        <div className="dash-table-wrap">
          <table>
            <caption>Valores de cada intervalo</caption>
            <thead>
              <tr>
                <th>Período</th>
                <th>Pedidos</th>
                <th>Vendas</th>
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.inicio_em}>
                  <td>
                    {dataHora(p.inicio_em)} — {hora(p.fim_em)}
                  </td>
                  <td>{p.pedidos}</td>
                  <td>{moeda(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

function Indicadores({ report }) {
  const r = report.resumo
  return (
    <>
      <div className="dash-metrics" aria-label="Indicadores da festa">
        <article className="dash-revenue">
          <span>Vendas confirmadas</span>
          <strong>{moeda(r.vendas_brutas)}</strong>
          <p>Valor bruto, antes de taxas e custos.</p>
        </article>
        {[
          ['Pedidos pagos', r.pedidos_pagos],
          ['Ticket médio', moeda(r.ticket_medio)],
          ['Itens vendidos', r.unidades_vendidas],
        ].map(([label, valor]) => (
          <article className="ops-card dash-metric" key={label}>
            <span>{label}</span>
            <strong>{valor}</strong>
          </article>
        ))}
      </div>
      <div className="dash-pickups">
        <Icon name="receipt" />
        <span>
          <strong>{r.aguardando_retirada}</strong> pedidos pagos aguardando
          retirada
        </span>
        <span>
          <strong>{r.pedidos_retirados}</strong> pedidos retirados
        </span>
      </div>
      <section className="ops-card dash-evolution">
        <div className="ops-card-heading">
          <div>
            <span className="ops-eyebrow">O RITMO DAS VENDAS</span>
            <h3>Ao longo da festa.</h3>
          </div>
          <span className="dash-caption">Até 48 intervalos</span>
        </div>
        {r.pedidos_pagos ? (
          <Grafico pontos={report.por_horario} />
        ) : (
          <p className="dash-no-sales">
            Nenhum pagamento confirmado neste período. As vendas aparecem aqui
            assim que forem confirmadas.
          </p>
        )}
      </section>
      <div className="dash-breakdown">
        <section className="ops-card">
          <span className="ops-eyebrow">MAIS PEDIDOS</span>
          <h3>Itens mais vendidos.</h3>
          {report.produtos.length ? (
            <div className="dash-table-wrap">
              <table>
                <caption>Até dez produtos, por unidades vendidas</caption>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Unidades</th>
                    <th>Vendas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.produtos.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">{p.nome}</th>
                      <td>{p.quantidade}</td>
                      <td>{moeda(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Ainda sem itens vendidos.</p>
          )}
        </section>
        <section className="ops-card">
          <span className="ops-eyebrow">PAGAMENTOS</span>
          <h3>Como foi pago.</h3>
          <ul className="dash-payment-list">
            {report.pagamentos.map((p) => (
              <li key={p.metodo}>
                <span>
                  {meios[p.metodo] || 'Outro meio'}
                  <small>{p.pedidos} pedidos</small>
                </span>
                <strong>{moeda(p.total)}</strong>
              </li>
            ))}
          </ul>
          {!report.pagamentos.length && (
            <p>Ainda sem pagamentos confirmados.</p>
          )}
        </section>
      </div>
      <p className="dash-caption">
        Vendas são contadas pelo horário de confirmação do pagamento, incluindo
        pedidos ainda não retirados. Os preços vêm do pedido; os nomes dos
        produtos são os do cadastro atual.
      </p>
    </>
  )
}

export default function OwnerDashboard({ request, onBusyChange = () => {} }) {
  const [list, setList] = useState(null)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [report, setReport] = useState(null)
  const [version, setVersion] = useState(0)
  const [listError, setListError] = useState('')
  const [reportError, setReportError] = useState('')
  const [loadingList, setLoadingList] = useState(true)
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const mounted = useRef(false)
  const busyRef = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    request(`${API_URL}/dono/festas?pagina=${page}&limite=20`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return
        if (!Array.isArray(data.festas))
          throw new Error('Não foi possível conferir o histórico de festas.')
        setList(data)
        setListError('')
        setSelected(
          (current) =>
            current ||
            (page === 1 ? data.aberta?.id : null) ||
            data.festas[0]?.id ||
            null
        )
      })
      .catch((error) => {
        if (!controller.signal.aborted) setListError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingList(false)
      })
    return () => controller.abort()
  }, [request, page, version])

  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    let inFlight = false
    async function load() {
      if (inFlight) return
      inFlight = true
      try {
        const data = await request(
          `${API_URL}/dono/festas/${selected}/dashboard`,
          { signal: controller.signal }
        )
        if (!controller.signal.aborted) {
          if (data.festa?.id !== selected)
            throw new Error(
              'Não foi possível conferir os indicadores desta festa.'
            )
          setReport(data)
          setReportError('')
          setList((previous) =>
            previous
              ? {
                  ...previous,
                  festas: previous.festas.map((f) =>
                    f.id === selected ? data.festa : f
                  ),
                  aberta:
                    previous.aberta?.id === selected
                      ? ['agendada', 'em_andamento'].includes(data.festa.estado)
                        ? data.festa
                        : null
                      : previous.aberta,
                }
              : previous
          )
        }
      } catch (error) {
        if (!controller.signal.aborted) setReportError(error.message)
      } finally {
        inFlight = false
      }
    }
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 15000)
    function visible() {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [selected, request, version])

  function refresh() {
    setLoadingList(true)
    setVersion((n) => n + 1)
  }

  function changePage(delta) {
    setLoadingList(true)
    setPage((n) => n + delta)
    setSelected(null)
    setReportError('')
  }

  async function save(operation, body) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    onBusyChange(true)
    const id = operation.festa?.id || operation.id
    const suffix = {
      edit: '/editar',
      finish: '/encerrar',
      cancel: '/cancelar',
    }[operation.kind]
    let data
    try {
      try {
        data = await request(
          `${API_URL}/dono/festas${operation.kind === 'create' ? '' : `/${id}${suffix}`}`,
          { method: 'POST', ...(body && { body }) }
        )
      } catch (error) {
        // Resposta perdida: só consulta. A criação usa UUID estável; encerramento
        // e cancelamento também são idempotentes no servidor.
        if (error.status && error.status < 500) throw error
        try {
          const check = await request(`${API_URL}/dono/festas/${id}/dashboard`)
          const festa = check.festa
          const done =
            operation.kind === 'create' ||
            (operation.kind === 'finish' && festa.estado === 'encerrada') ||
            (operation.kind === 'cancel' && festa.estado === 'cancelada') ||
            (operation.kind === 'edit' &&
              festa.versao === body.versao + 1 &&
              festa.nome === body.nome &&
              new Date(festa.inicio_em).getTime() ===
                new Date(body.inicio_em).getTime())
          if (!done) throw error
          data = festa
        } catch {
          throw error
        }
      }
      if (data?.id !== id)
        throw new Error(
          'A resposta não confirmou a festa. Atualize o painel para conferir.'
        )
      if (!mounted.current) return
      setAction(null)
      setSelected(data.id)
      setReport(null)
      setPage(1)
      refresh()
      setNotice(
        {
          create: 'Festa salva. O período foi definido.',
          edit: 'Agendamento atualizado.',
          finish: 'Festa encerrada. O resumo continua no histórico.',
          cancel: 'Agendamento cancelado.',
        }[operation.kind]
      )
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
      onBusyChange(false)
    }
  }

  const current = report?.festa.id === selected ? report : null
  const festa = current?.festa
  return (
    <section className="owner-dashboard" aria-labelledby="dashboard-titulo">
      <div className="ops-card-heading">
        <div>
          <span className="ops-eyebrow">CADA FESTA CONTA</span>
          <h2 id="dashboard-titulo">Vendas da festa.</h2>
          <p>Escolha o período. Acompanhe os resultados.</p>
        </div>
        <button
          className="ops-button ops-button-primary"
          disabled={busy || loadingList || Boolean(list?.aberta)}
          onClick={() => {
            setNotice('')
            setAction({ kind: 'create', id: crypto.randomUUID() })
          }}
        >
          <Icon name="plus" size={18} /> Nova festa
        </button>
      </div>
      {notice && <OperationNotice variant="success" title={notice} />}
      {listError && (
        <OperationNotice
          variant="error"
          title="Não foi possível atualizar o histórico."
        >
          {listError}
          <button
            className="ops-button ops-button-outline"
            disabled={busy}
            onClick={refresh}
          >
            Tentar novamente
          </button>
        </OperationNotice>
      )}
      {loadingList && !list && (
        <OperationNotice variant="loading" title="Carregando suas festas…" />
      )}
      {list && !list.total && !loadingList && (
        <div className="dash-welcome ops-card">
          <Icon name="calendar" size={40} />
          <h3>Cada festa, sua história.</h3>
          <p>
            Inicie a contagem agora ou escolha uma data e hora. Os indicadores
            só aparecem quando o período começar.
          </p>
          <span>As festas anteriores continuam no histórico.</span>
        </div>
      )}
      {list?.total > 0 && (
        <div className="dash-layout">
          <div className="dash-content" aria-busy={!current && !reportError}>
            {reportError && (
              <OperationNotice
                variant="warning"
                title="Não foi possível atualizar os indicadores."
              >
                {reportError}
                {current && ' Os valores abaixo são da última consulta.'}
                <button
                  className="ops-button ops-button-outline"
                  disabled={busy}
                  onClick={refresh}
                >
                  Atualizar painel
                </button>
              </OperationNotice>
            )}
            {!current && !reportError && (
              <OperationNotice
                variant="loading"
                title="Conferindo os indicadores…"
              />
            )}
            {current && (
              <>
                <header className="dash-period">
                  <div>
                    <span className={`dash-status is-${festa.estado}`}>
                      {estados[festa.estado]}
                    </span>
                    <h3>{festa.nome}</h3>
                    <p>
                      Início: {dataHora(festa.inicio_em)}
                      {festa.fim_em && ` até ${dataHora(festa.fim_em)}`}
                    </p>
                  </div>
                  <div className="dash-period-actions">
                    <button
                      className="ops-button ops-button-outline"
                      disabled={busy}
                      onClick={refresh}
                    >
                      <Icon name="refresh" size={18} /> Atualizar
                    </button>
                    {festa.estado === 'em_andamento' && (
                      <button
                        className="ops-button ops-button-outline"
                        disabled={busy}
                        onClick={() => setAction({ kind: 'finish', festa })}
                      >
                        Encerrar festa
                      </button>
                    )}
                    {festa.estado === 'agendada' && (
                      <>
                        <button
                          className="ops-button ops-button-outline"
                          disabled={busy}
                          onClick={() => setAction({ kind: 'edit', festa })}
                        >
                          Editar agendamento
                        </button>
                        <button
                          className="ops-button ops-button-outline"
                          disabled={busy}
                          onClick={() => setAction({ kind: 'cancel', festa })}
                        >
                          Cancelar agendamento
                        </button>
                      </>
                    )}
                  </div>
                </header>
                {current.resumo ? (
                  <Indicadores report={current} />
                ) : (
                  <div className="dash-welcome ops-card">
                    <Icon name="calendar" size={36} />
                    <h3>
                      {festa.estado === 'cancelada'
                        ? 'Agendamento cancelado.'
                        : 'Tudo pronto para começar.'}
                    </h3>
                    <p>
                      {festa.estado === 'cancelada'
                        ? 'Nenhum período de vendas é atribuído a este agendamento.'
                        : `A contagem começa em ${dataHora(festa.inicio_em)}. Os indicadores serão liberados automaticamente, sem precisar manter esta página aberta.`}
                    </p>
                  </div>
                )}
                <p className="dash-caption">
                  Última consulta: {dataHora(current.servidor_agora)}.
                  Atualização automática a cada 15 segundos com esta aba
                  visível.
                </p>
              </>
            )}
          </div>
          <aside
            className="ops-card dash-history"
            aria-labelledby="dash-history-title"
          >
            <span className="ops-eyebrow">SEUS PERÍODOS</span>
            <h3 id="dash-history-title">Histórico de festas.</h3>
            {list.aberta && (
              <p>
                Encerre a festa atual ou cancele seu agendamento para criar
                outra.
              </p>
            )}
            <ul>
              {list.festas.map((f) => (
                <li key={f.id}>
                  <button
                    disabled={busy}
                    aria-pressed={selected === f.id}
                    onClick={() => {
                      setSelected(f.id)
                      setReportError('')
                      setNotice('')
                    }}
                  >
                    <strong>{f.nome}</strong>
                    <span>{estados[f.estado]}</span>
                    <time dateTime={f.inicio_em}>{dataHora(f.inicio_em)}</time>
                  </button>
                </li>
              ))}
            </ul>
            <div className="dash-pagination">
              <button
                className="ops-button ops-button-outline"
                disabled={busy || loadingList || page === 1}
                onClick={() => changePage(-1)}
              >
                Anterior
              </button>
              <button
                className="ops-button ops-button-outline"
                disabled={busy || loadingList || !list.tem_proxima}
                onClick={() => changePage(1)}
              >
                Próxima
              </button>
            </div>
            <p>
              Página {page} · {list.total} festas
            </p>
          </aside>
        </div>
      )}
      {action && (
        <FestaDialog
          key={action.id || action.kind + action.festa.id}
          action={action}
          busy={busy}
          onClose={() => setAction(null)}
          onSave={save}
        />
      )}
    </section>
  )
}
