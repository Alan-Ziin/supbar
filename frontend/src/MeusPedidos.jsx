import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { request } from './api'
import { moeda } from './cart'
import { podeRetirar, textoSituacao } from './orders'
import Icon from './Icon'
import QrDialog from './QrDialog'
import { navigate } from './navigation'

function PagarPedido({ pedidoId }) {
  return (
    <div className="pay-order">
      <button
        className="button button-primary"
        onClick={() => {
          localStorage.setItem('supbar.ultimo_pedido', String(pedidoId))
          localStorage.setItem('supbar.aba.v1', 'pedidos')
          navigate(`/checkout/${pedidoId}`)
        }}
      >
        Pagar pedido <Icon name="arrow" />
      </button>
      <span className="payment-provider">
        <Icon name="shield" size={14} /> Via Mercado Pago
      </span>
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
          {pedidos.map((pedido, index) => {
            const disponivel = podeRetirar(pedido)
            const aguardando =
              pedido.status_pagamento === 'aguardando_pagamento' &&
              pedido.status !== 'retirado'
            return (
              <article
                className={`order-card${disponivel ? ' order-paid' : ''}${pedido.status === 'retirado' ? ' order-collected' : ''}`}
                key={pedido.id}
                style={{ '--i': Math.min(index, 8) }}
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
