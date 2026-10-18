import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { request } from './api'
import { moeda } from './cart'
import { podeRetirar, textoSituacao } from './orders'
import Icon from './Icon'
import QrDialog from './QrDialog'

function PagarComPix({ pedidoId, pixInicial = null }) {
  const [pix, setPix] = useState(pixInicial)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [copiado, setCopiado] = useState(false)

  async function gerar() {
    setCarregando(true)
    setErro('')
    try {
      setPix(
        await request(`/pedido/${pedidoId}/pix`, {
          method: 'POST',
          body: { uuid_client: localStorage.getItem('uuid_cliente') },
        })
      )
    } catch (error) {
      setErro(error.message)
    } finally {
      setCarregando(false)
    }
  }
  async function copiar() {
    try {
      await navigator.clipboard.writeText(pix.qr_code)
      setCopiado(true)
    } catch {
      setErro('Abra “Ver código Pix” abaixo para selecionar e copiar o código.')
    }
  }
  if (!pix)
    return (
      <div>
        <button
          className="button button-primary"
          onClick={gerar}
          disabled={carregando}
        >
          {carregando ? 'Gerando Pix…' : 'Pagar com Pix'}
          <Icon name="arrow" />
        </button>
        {erro && (
          <p className="inline-error" role="alert">
            {erro}
          </p>
        )}
      </div>
    )
  if (!pix.qr_code)
    return (
      <div className="payment-pending">
        <Icon name="clock" />
        <p>O Pix está sendo preparado.</p>
        <button className="text-button" onClick={gerar} disabled={carregando}>
          Atualizar Pix
        </button>
      </div>
    )
  return (
    <div className="pix-panel">
      <div className="pix-heading">
        <Icon name="qr" />
        <div>
          <strong>Pague com Pix</strong>
          <p>Use o aplicativo do seu banco ou copie o código.</p>
        </div>
      </div>
      <div className="pix-code">
        <QRCodeSVG
          value={pix.qr_code}
          size={232}
          level="M"
          marginSize={4}
          title="QR Code de pagamento Pix"
        />
      </div>
      <button className="button button-primary" onClick={copiar}>
        <Icon name={copiado ? 'check' : 'copy'} />
        {copiado ? 'Código copiado' : 'Copiar código Pix'}
      </button>
      <details className="pix-manual">
        <summary>Ver código Pix</summary>
        <textarea
          aria-label="Código Pix para copiar manualmente"
          readOnly
          value={pix.qr_code}
          onFocus={(event) => event.target.select()}
        />
      </details>
      <p className="muted small">
        Este é o QR de pagamento. O QR para retirar aparece depois da
        confirmação.
      </p>
      {erro && (
        <p className="inline-error" role="alert">
          {erro}
        </p>
      )}
    </div>
  )
}

function PagarPedido({ pedidoId }) {
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [pixAntigo, setPixAntigo] = useState(null)
  async function pagar() {
    if (carregando) return
    const uuid = localStorage.getItem('uuid_cliente')
    if (!uuid) {
      setErro('Sua sessão não foi encontrada. Atualize a página.')
      return
    }
    setCarregando(true)
    setErro('')
    try {
      const dados = await request(`/pedido/${pedidoId}/checkout`, {
        method: 'POST',
        body: { uuid_client: uuid },
      })
      if (dados.tipo_pagamento === 'pix') {
        setPixAntigo(dados)
        return
      }
      if (!dados.checkout_url)
        throw new Error(
          'O link do pagamento ainda não está disponível. Tente novamente.'
        )
      const destino = new URL(dados.checkout_url)
      if (destino.protocol !== 'https:')
        throw new Error('O link do pagamento não pôde ser aberto.')
      localStorage.setItem('supbar.ultimo_pedido', String(pedidoId))
      localStorage.setItem('supbar.aba.v1', 'pedidos')
      window.location.assign(destino.href)
    } catch (error) {
      setErro(error.message)
    } finally {
      setCarregando(false)
    }
  }
  if (pixAntigo)
    return <PagarComPix pedidoId={pedidoId} pixInicial={pixAntigo} />
  return (
    <div className="pay-order">
      <button
        className="button button-primary"
        onClick={pagar}
        disabled={carregando}
      >
        {carregando ? (
          <>
            <span className="spinner" /> Abrindo pagamento…
          </>
        ) : (
          <>
            Pagar pedido <Icon name="arrow" />
          </>
        )}
      </button>
      <span className="payment-provider">
        <Icon name="shield" size={14} /> Via Mercado Pago
      </span>
      {erro && (
        <p className="inline-error" role="alert">
          {erro}
        </p>
      )}
    </div>
  )
}

export default function MeusPedidos({ onExplore, onCounts }) {
  const [pedidos, setPedidos] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [atualizando, setAtualizando] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const [ampliado, setAmpliado] = useState(null)

  useEffect(() => {
    let ativo = true,
      emAndamento = false
    const controller = new AbortController()
    async function carregar() {
      if (emAndamento) return
      const uuid = localStorage.getItem('uuid_cliente')
      if (!uuid) return
      emAndamento = true
      setAtualizando(true)
      try {
        const dados = await request(
          `/clientes/${encodeURIComponent(uuid)}/pedidos`,
          { signal: controller.signal }
        )
        if (!Array.isArray(dados))
          throw new Error('Não foi possível ler seus pedidos.')
        if (ativo) {
          setPedidos(dados)
          setErro('')
          onCounts?.(dados.filter(podeRetirar).length)
        }
      } catch (error) {
        if (ativo) setErro(error.message)
      } finally {
        emAndamento = false
        if (ativo) {
          setCarregando(false)
          setAtualizando(false)
        }
      }
    }
    carregar()
    const timer = setInterval(carregar, 5000)
    function onVisible() {
      if (document.visibilityState === 'visible') carregar()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      ativo = false
      clearInterval(timer)
      controller.abort()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tentativa, onCounts])

  const pedidoAmpliado = pedidos.find(
    (pedido) => pedido.id === ampliado && podeRetirar(pedido)
  )
  return (
    <>
      <div className="orders-heading">
        <div>
          <span className="eyebrow">DO PAGAMENTO AO BALCÃO</span>
          <h1>Seus pedidos.</h1>
          <p className="muted">Tudo por aqui, sem perder o ritmo da festa.</p>
        </div>
        <button
          className="button button-outline refresh-button"
          onClick={() => setTentativa((value) => value + 1)}
          disabled={atualizando}
        >
          <Icon name="refresh" />{' '}
          <span>{atualizando ? 'Atualizando…' : 'Atualizar'}</span>
        </button>
      </div>
      <div className="orders-info">
        <Icon name="info" size={18} />
        <span>
          Depois de pagar, aguarde a confirmação e apresente o{' '}
          <strong>QR de retirada</strong> no balcão.
        </span>
      </div>
      {erro && (
        <div className="error-box" role="alert">
          <Icon name="info" />
          <div>
            <strong>Não conseguimos atualizar seus pedidos.</strong>
            <p>{erro} Seus pedidos anteriores continuam aqui.</p>
          </div>
          <button
            className="text-button"
            onClick={() => setTentativa((value) => value + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}
      {carregando ? (
        <div className="orders-loading" role="status">
          <span className="spinner" />
          <p>Buscando seus pedidos…</p>
        </div>
      ) : pedidos.length === 0 && !erro ? (
        <div className="empty-orders">
          <div className="empty-icon">
            <Icon name="receipt" size={36} />
          </div>
          <span className="eyebrow">A PRIMEIRA RODADA É SUA</span>
          <h2>Seu próximo brinde começa aqui.</h2>
          <p>
            Escolha no cardápio. Seus pedidos e o QR de retirada vão aparecer
            nesta aba.
          </p>
          <button className="button button-primary" onClick={onExplore}>
            Explorar o cardápio <Icon name="arrow" />
          </button>
          <div className="empty-steps">
            <span>
              <Icon name="glass" size={17} /> Escolha
            </span>
            <span>
              <Icon name="shield" size={17} /> Pague
            </span>
            <span>
              <Icon name="qr" size={17} /> Retire
            </span>
          </div>
        </div>
      ) : (
        <div className="orders-grid">
          {pedidos.map((pedido) => {
            const disponivel = podeRetirar(pedido)
            const aguardando =
              pedido.status_pagamento === 'aguardando_pagamento' &&
              pedido.status !== 'retirado'
            return (
              <article
                className={`order-card${disponivel ? ' order-paid' : ''}${pedido.status === 'retirado' ? ' order-collected' : ''}`}
                key={pedido.id}
              >
                <header className="order-card-header">
                  <div className="order-number">
                    <span className="eyebrow">SEU PEDIDO</span>
                    <h2>#{pedido.id}</h2>
                  </div>
                  <span
                    className={`status-label${disponivel ? ' status-paid' : ''}`}
                  >
                    <Icon
                      name={
                        pedido.status === 'retirado' || disponivel
                          ? 'check'
                          : 'clock'
                      }
                      size={14}
                    />
                    {textoSituacao(pedido)}
                  </span>
                </header>
                <ul className="order-items">
                  {(pedido.itens || []).map((item, index) => (
                    <li key={index}>
                      <span className="order-item-qty">{item.quantidade}×</span>
                      <span>{item.nome}</span>
                      {item.preco_unitario !== undefined && (
                        <strong>
                          {moeda(Number(item.preco_unitario) * item.quantidade)}
                        </strong>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="order-total">
                  <span>Total do pedido</span>
                  <strong>{moeda(pedido.total)}</strong>
                </div>
                {disponivel && (
                  <div className="pickup-section">
                    <div className="pickup-code">
                      <QRCodeSVG
                        value={pedido.codigo_retirada}
                        size={164}
                        level="M"
                        marginSize={4}
                        title={`QR de retirada do pedido ${pedido.id}`}
                      />
                    </div>
                    <div className="pickup-copy">
                      <span className="eyebrow">SUA RODADA ESTÁ GARANTIDA</span>
                      <h3>Mostre no balcão.</h3>
                      <p>
                        Apresente este QR para a equipe conferir e entregar seus
                        itens.
                      </p>
                      <button
                        className="button button-primary"
                        onClick={() => setAmpliado(pedido.id)}
                      >
                        <Icon name="expand" size={18} /> Ampliar QR Code
                      </button>
                    </div>
                  </div>
                )}
                {aguardando && (
                  <div className="order-payment">
                    <p>Finalize o pagamento para liberar seu QR de retirada.</p>
                    <PagarPedido pedidoId={pedido.id} />
                    <p className="payment-hint">
                      Já pagou? Aguarde a confirmação. A atualização é
                      automática.
                    </p>
                  </div>
                )}
                {pedido.status === 'retirado' && (
                  <div className="collected-note">
                    <Icon name="check" size={17} /> Pedido retirado. Aproveite a
                    festa!
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
      {!carregando && pedidos.length > 0 && (
        <p className="orders-auto-update">
          <span className="subtle-dot" /> Seus pedidos são atualizados
          automaticamente.
        </p>
      )}
      {pedidoAmpliado && (
        <QrDialog pedido={pedidoAmpliado} onClose={() => setAmpliado(null)} />
      )}
    </>
  )
}
