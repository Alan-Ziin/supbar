import { useEffect, useRef, useState } from 'react'
import { API_URL } from '../api'
import { fetchJson } from '../http'
import OperationNotice from './OperationNotice'
import './withdrawals.css'

const dinheiro = (valor) =>
  Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function Registro({ registro, ownerKey, request }) {
  const [documento, setDocumento] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const requisicao = useRef(null)

  useEffect(() => () => requisicao.current?.abort(), [])

  async function mostrarDocumento() {
    if (requisicao.current) return
    const controller = new AbortController()
    requisicao.current = controller
    setCarregando(true)
    setErro('')
    try {
      const dados = await request(`${API_URL}/dono/retiradas/${registro.id}`, {
        ...(ownerKey && { headers: { 'X-API-Key': ownerKey } }),
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!controller.signal.aborted) setDocumento(dados.pagador.documento)
    } catch (falha) {
      if (!controller.signal.aborted) setErro(falha.message)
    } finally {
      if (!controller.signal.aborted) setCarregando(false)
      requisicao.current = null
    }
  }

  return (
    <article
      className="ops-card withdrawal-record"
      aria-labelledby={`retirada-${registro.id}`}
    >
      <header>
        <div>
          <span className="ops-eyebrow">ENTREGA CONFIRMADA</span>
          <h3 id={`retirada-${registro.id}`}>Pedido #{registro.pedido_id}</h3>
        </div>
        <strong>{dinheiro(registro.total)}</strong>
      </header>
      <dl>
        <div>
          <dt>Entregue por</dt>
          <dd>
            {registro.bartender ? (
              <>
                <strong>{registro.bartender.nome}</strong>
                <small>{registro.bartender.login}</small>
              </>
            ) : (
              'Chave compartilhada do bar — sem identificação individual'
            )}
          </dd>
        </div>
        <div>
          <dt>Data e hora</dt>
          <dd>
            <time dateTime={registro.retirado_em}>
              {new Date(registro.retirado_em).toLocaleString('pt-BR', {
                timeZoneName: 'short',
              })}
            </time>
          </dd>
        </div>
        <div>
          <dt>E-mail informado no pagamento</dt>
          <dd>{registro.pagador.email || 'Não registrado neste pagamento'}</dd>
        </div>
        <div>
          <dt>
            {registro.pagador.documento_tipo || 'Documento'} informado no
            pagamento
          </dt>
          <dd>
            <span>
              {documento ||
                registro.pagador.documento ||
                'Não registrado neste pagamento'}
            </span>
            {registro.pagador.documento && (
              <button
                className="ops-button ops-button-outline"
                type="button"
                disabled={carregando}
                aria-expanded={Boolean(documento)}
                onClick={
                  documento ? () => setDocumento(null) : mostrarDocumento
                }
              >
                {carregando
                  ? 'Consultando…'
                  : documento
                    ? 'Ocultar documento'
                    : 'Ver documento completo'}
              </button>
            )}
          </dd>
        </div>
        <div>
          <dt>Pagamento Mercado Pago</dt>
          <dd>{registro.id_pagamento_externo || 'Não registrado'}</dd>
        </div>
      </dl>
      {erro && <OperationNotice variant="error" title={erro} />}
      <ul aria-label="Itens entregues">
        {registro.itens.map((item, indice) => (
          <li key={indice}>
            {item.quantidade}× {item.nome}{' '}
            <span>{dinheiro(item.preco_unitario)} cada</span>
          </li>
        ))}
      </ul>
    </article>
  )
}

export default function OwnerWithdrawals({ ownerKey, request = fetchJson }) {
  const [busca, setBusca] = useState('')
  const [consulta, setConsulta] = useState({
    pedido: '',
    cursor: null,
    versao: 0,
  })
  const [resultado, setResultado] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function carregar() {
      setCarregando(true)
      setResultado(null)
      setErro('')
      const parametros = new URLSearchParams({ limite: '20' })
      if (consulta.pedido) parametros.set('pedido_id', consulta.pedido)
      if (consulta.cursor) parametros.set('antes_de', consulta.cursor)
      try {
        const dados = await request(`${API_URL}/dono/retiradas?${parametros}`, {
          ...(ownerKey && { headers: { 'X-API-Key': ownerKey } }),
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!Array.isArray(dados.registros))
          throw new Error('Resposta inválida do histórico.')
        if (!controller.signal.aborted) setResultado(dados)
      } catch (falha) {
        if (!controller.signal.aborted) setErro(falha.message)
      } finally {
        if (!controller.signal.aborted) setCarregando(false)
      }
    }
    carregar()
    return () => controller.abort()
  }, [ownerKey, consulta, request])

  function atualizar() {
    setConsulta((atual) => ({
      ...atual,
      cursor: null,
      versao: atual.versao + 1,
    }))
  }

  return (
    <section
      className="withdrawal-history"
      aria-labelledby="historico-retiradas"
    >
      <div className="ops-card-heading">
        <div>
          <span className="ops-eyebrow">HISTÓRICO DO BALCÃO</span>
          <h2 id="historico-retiradas">Retiradas</h2>
          <p>
            Veja quem confirmou cada entrega. Os dados do pagador são os
            informados no checkout.
          </p>
        </div>
        <button
          className="ops-button ops-button-outline"
          type="button"
          onClick={atualizar}
          disabled={carregando}
        >
          Atualizar histórico
        </button>
      </div>
      <form
        className="withdrawal-search"
        onSubmit={(evento) => {
          evento.preventDefault()
          setConsulta((atual) => ({
            pedido: busca,
            cursor: null,
            versao: atual.versao + 1,
          }))
        }}
      >
        <label htmlFor="busca-pedido-retirada">Número do pedido</label>
        <div>
          <input
            id="busca-pedido-retirada"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            placeholder="Todos os pedidos"
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
          />
          <button
            className="ops-button ops-button-primary"
            type="submit"
            disabled={carregando}
          >
            Buscar
          </button>
        </div>
      </form>
      {carregando && (
        <OperationNotice variant="loading" title="Carregando histórico…" />
      )}
      {erro && (
        <OperationNotice variant="error" title={erro}>
          <button
            className="ops-button ops-button-outline"
            type="button"
            onClick={atualizar}
          >
            Tentar novamente
          </button>
        </OperationNotice>
      )}
      {!carregando && resultado?.registros.length === 0 && (
        <OperationNotice title="Nenhuma retirada encontrada.">
          O histórico registra as entregas confirmadas após esta atualização.
        </OperationNotice>
      )}
      {!carregando &&
        resultado?.registros.map((registro) => (
          <Registro
            key={registro.id}
            registro={registro}
            ownerKey={ownerKey}
            request={request}
          />
        ))}
      {!carregando && resultado?.proximo_cursor && (
        <button
          className="ops-button ops-button-outline"
          type="button"
          onClick={() =>
            setConsulta((atual) => ({
              ...atual,
              cursor: resultado.proximo_cursor,
            }))
          }
        >
          Ver retiradas anteriores
        </button>
      )}
      {!carregando && consulta.cursor && (
        <button
          className="ops-button ops-button-outline"
          type="button"
          onClick={atualizar}
        >
          Voltar às mais recentes
        </button>
      )}
    </section>
  )
}
