import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import BrandLogo from '../BrandLogo'
import Icon from '../Icon'
import { request } from '../api'
import { moeda } from '../cart'
import { navigate } from '../navigation'
import PaymentFields from './PaymentFields'
import { inicializarMercadoPago, prepararDispositivo } from './sdk'
import usePixDeadline from './usePixDeadline'
import './checkout.css'
import './checkout-redesign.css'

function voltarPedidos(event) {
  if (event) event.preventDefault()
  localStorage.setItem('supbar.aba.v1', 'pedidos')
  navigate('/')
}

function podeApple(config) {
  try {
    return Boolean(
      config?.apple_pay.enabled &&
        config.apple_pay.domain === window.location.hostname &&
        window.ApplePaySession?.canMakePayments()
    )
  } catch {
    return false
  }
}

export default function Checkout({ pedidoId }) {
  const client = localStorage.getItem('uuid_cliente')
  const [config, setConfig] = useState(null)
  const [payment, setPayment] = useState(null)
  const [error, setError] = useState(
    client
      ? ''
      : 'Sua sessão não foi encontrada. Volte ao cardápio neste navegador.'
  )
  const [loading, setLoading] = useState(Boolean(client))
  const [method, setMethod] = useState('pix')
  const [email, setEmail] = useState('')
  const [documento, setDocumento] = useState('')
  const [contactReady, setContactReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const busyRef = useRef(false)
  const mounted = useRef(false)
  const retryBody = useRef(null)
  const form = useRef(null)
  const attemptKey = useRef(null)
  const [canRetry, setCanRetry] = useState(false)
  const remaining = usePixDeadline(payment)
  const expired = remaining !== null && remaining <= 0
  const payer = useMemo(
    () => ({
      email: email.trim(),
      identification: { type: 'CPF', number: documento },
    }),
    [email, documento]
  )

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    let inFlight = false
    async function consultar(initial = false) {
      if (inFlight || !client) return
      inFlight = true
      try {
        const status = await request(`/pedido/${pedidoId}/pagamento/status`, {
          method: 'POST',
          body: { uuid_client: client },
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (status.tentativa_id) attemptKey.current = status.tentativa_id
        setPayment(status)
        if (initial) {
          const configuration = await request('/pagamentos/config', {
            signal: controller.signal,
          })
          if (!controller.signal.aborted) setConfig(configuration)
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message)
      } finally {
        inFlight = false
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    if (client) consultar(true)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') consultar()
    }, 8000)
    return () => {
      mounted.current = false
      controller.abort()
      clearInterval(interval)
    }
  }, [pedidoId, client, attempt])

  useEffect(() => {
    if (!['novo', 'recusado'].includes(payment?.status)) return
    if (config?.public_key) {
      inicializarMercadoPago(config.public_key).catch(() => {})
    }
    // Começa durante o preenchimento, sem depender do formulário de cartão.
    if (config?.device_id_enabled === true) prepararDispositivo()
  }, [config?.public_key, config?.device_id_enabled, payment?.status])

  const active = payment && !['novo', 'recusado'].includes(payment.status)
  const appleAvailable = podeApple(config)
  // 1 dados · 2 pagamento · 3 confirmação · 4 concluído
  const step =
    !payment || !config
      ? 1
      : payment.status === 'pago'
        ? 4
        : active
          ? 3
          : contactReady
            ? 2
            : 1

  async function consultarAgora() {
    if (busyRef.current || !client) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const status = await request(`/pedido/${pedidoId}/pagamento/status`, {
        method: 'POST',
        body: { uuid_client: client, atualizar: true },
      })
      if (mounted.current) setPayment(status)
    } catch (failure) {
      if (mounted.current) setError(failure.message)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function enviar(details = {}, repetir = false) {
    if (busyRef.current) return
    if (!repetir && !form.current?.reportValidity()) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      if (!attemptKey.current || payment?.status === 'recusado')
        attemptKey.current = crypto.randomUUID()
      // SDK e dispositivo carregam em paralelo. Se o SDK falhar, o Pix
      // continua disponível; retomadas usam somente o corpo anterior.
      const [deviceId] = await Promise.all([
        !repetir && config?.device_id_enabled === true
          ? prepararDispositivo()
          : undefined,
        !repetir && method === 'pix' && config?.public_key
          ? inicializarMercadoPago(config.public_key).catch(() => {})
          : undefined,
      ])
      if (!mounted.current) return
      const body = repetir
        ? retryBody.current
        : {
            uuid_client: client,
            tentativa_id: attemptKey.current,
            metodo: method,
            ...(deviceId && { device_id: deviceId }),
            payer:
              method === 'cartao' && details.payer
                ? {
                    email: details.payer.email || email.trim(),
                    identification: details.payer.identification || {
                      type: 'CPF',
                      number: documento,
                    },
                  }
                : {
                    email: email.trim(),
                    identification: { type: 'CPF', number: documento },
                  },
            ...(method !== 'pix' && {
              token: details.token,
              payment_method_id: details.payment_method_id,
              installments: 1,
            }),
          }
      if (!body) return
      setCanRetry(true)
      retryBody.current = body // Apenas em memória. Nunca salvar token, CPF ou e-mail no storage.
      const status = await request(`/pedido/${pedidoId}/pagamento`, {
        method: 'POST',
        body,
      })
      if (mounted.current) {
        setPayment(status)
        if (['pago', 'recusado', 'pendente'].includes(status.status)) {
          retryBody.current = null
          setCanRetry(false)
        }
      }
    } catch (failure) {
      if (!mounted.current) return
      setError(failure.message)
      // A resposta pode ter se perdido depois da cobrança. Conferir antes de liberar outra.
      try {
        const status = await request(`/pedido/${pedidoId}/pagamento/status`, {
          method: 'POST',
          body: { uuid_client: client },
        })
        if (mounted.current) setPayment(status)
      } catch {
        if (mounted.current)
          setPayment((previous) => ({ ...previous, status: 'incerto' }))
      }
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  function escolher(value) {
    if (busyRef.current || active) return
    retryBody.current = null
    setCanRetry(false)
    attemptKey.current = null
    setMethod(value)
    setError('')
  }

  async function copiar() {
    if (expired || !payment?.qr_code) return
    try {
      await navigator.clipboard.writeText(payment.qr_code)
      setCopied(true)
    } catch {
      setError('Selecione e copie o código Pix no campo abaixo.')
    }
  }

  return (
    <div className="checkout-page">
      <a href="#checkout-content" className="checkout-skip">
        Pular para o pagamento
      </a>
      <header className="checkout-header">
        <a
          href="/"
          aria-label="SUPBAR, voltar ao cardápio"
          onClick={voltarPedidos}
        >
          <BrandLogo />
        </a>
        <span>
          <Icon name="shield" size={16} /> Pagamento seguro
        </span>
      </header>
      <main id="checkout-content" className="checkout-layout">
        <section className="checkout-form">
          <a href="/" className="checkout-back" onClick={voltarPedidos}>
            ← Voltar aos pedidos
          </a>
          <span className="checkout-eyebrow">ÚLTIMO PASSO</span>
          <h1>
            <span className="checkout-line-mask">
              <span>Sua rodada.</span>
            </span>
            <span className="checkout-line-mask">
              <span>
                Do seu <em>jeito.</em>
              </span>
            </span>
          </h1>
          <p className="checkout-lead">Pague por aqui. Retire no balcão.</p>
          <ol className="checkout-steps" aria-label="Etapas do pagamento">
            {['Dados', 'Pagamento', 'Confirmação'].map((label, index) => (
              <li
                key={label}
                className={
                  step > index + 1
                    ? 'is-done'
                    : step === index + 1
                      ? 'is-current'
                      : ''
                }
                aria-current={step === index + 1 ? 'step' : undefined}
              >
                <span aria-hidden="true">{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>
          {error && (
            <div className="checkout-alert" role="alert">
              <Icon name="info" size={18} />
              <p>{error}</p>
            </div>
          )}
          {loading ? (
            <p role="status">Preparando seu pedido…</p>
          ) : !payment || !config ? (
            <button
              type="button"
              onClick={() => {
                setError('')
                setLoading(true)
                setAttempt((n) => n + 1)
              }}
            >
              Tentar novamente
            </button>
          ) : payment.status === 'pago' ? (
            <div className="checkout-confirmed" role="status">
              <span className="checkout-stamp" aria-hidden="true">
                PAGO
              </span>
              <Icon name="check" size={32} />
              <h2>Pagamento confirmado.</h2>
              <p>
                Seu QR de retirada está pronto. Mostre no balcão para receber o
                pedido.
              </p>
              <a className="checkout-primary" href="/" onClick={voltarPedidos}>
                Ver QR de retirada <Icon name="qr" />
              </a>
            </div>
          ) : payment.status === 'legado' ? (
            <div className="checkout-status">
              <h2>Este pedido já tem um pagamento.</h2>
              <p>Continue pelo pagamento que você abriu anteriormente.</p>
              {/^https:\/\/(www\.)?mercadopago\.com\.br\//.test(
                payment.checkout_url || ''
              ) && (
                <a className="checkout-primary" href={payment.checkout_url}>
                  Continuar pagamento anterior
                </a>
              )}
            </div>
          ) : active ? (
            <div className="checkout-status" role="status">
              <span className="checkout-eyebrow">PEDIDO #{pedidoId}</span>
              <h2>
                {expired
                  ? 'Prazo do Pix encerrado.'
                  : payment.metodo === 'pix' && payment.qr_code
                    ? 'Seu Pix está pronto.'
                    : 'Aguardando confirmação.'}
              </h2>
              {expired ? (
                <p>
                  Não efetue o pagamento deste código. Estamos confirmando o
                  cancelamento; depois você poderá gerar um novo Pix, sujeito à
                  disponibilidade.
                </p>
              ) : payment.metodo === 'pix' && payment.qr_code ? (
                <>
                  <p>Escaneie no app do seu banco ou copie o código.</p>
                  {remaining !== null && (
                    <p
                      className="checkout-pix-countdown"
                      aria-label="Tempo restante para pagar"
                    >
                      Pague em{' '}
                      <strong>
                        {String(Math.floor(remaining / 60)).padStart(2, '0')}:
                        {String(remaining % 60).padStart(2, '0')}
                      </strong>
                    </p>
                  )}
                  <div className="checkout-pix">
                    <QRCodeSVG
                      value={payment.qr_code}
                      size={232}
                      marginSize={4}
                      title="QR Code de pagamento Pix"
                    />
                  </div>
                  <button
                    className="checkout-primary"
                    type="button"
                    data-copied={String(copied)}
                    onClick={copiar}
                  >
                    {copied ? 'Código copiado!' : 'Copiar código Pix'}
                    <Icon name="copy" />
                  </button>
                  <details>
                    <summary>Ver código Pix</summary>
                    <textarea
                      readOnly
                      aria-label="Código Pix"
                      value={payment.qr_code}
                      onFocus={(e) => e.target.select()}
                    />
                  </details>
                  <p className="checkout-note">
                    {remaining === null
                      ? 'O QR de retirada aparece após a confirmação.'
                      : 'Você tem 6 minutos após gerar o Pix. Ao fim do prazo, solicitamos o cancelamento. O QR de retirada aparece após a confirmação do pagamento.'}
                  </p>
                </>
              ) : (
                <p>
                  Estamos conferindo seu pagamento. Você pode acompanhar por
                  aqui ou em Seus pedidos.
                </p>
              )}
              {['incerto', 'preparado'].includes(payment.status) && (
                <p className="checkout-note">
                  A conexão pode ter sido interrompida. Aguarde a confirmação
                  antes de iniciar outro pagamento.
                </p>
              )}
              <button type="button" onClick={consultarAgora} disabled={busy}>
                {busy ? 'Consultando…' : 'Consultar pagamento'}
              </button>
              {payment.status === 'incerto' && canRetry && (
                <button
                  type="button"
                  onClick={() => enviar({}, true)}
                  disabled={busy}
                >
                  Retomar a mesma tentativa
                </button>
              )}
            </div>
          ) : (
            <>
              {payment.status === 'recusado' && (
                <div className="checkout-alert" role="status">
                  {expired
                    ? 'O prazo do Pix terminou e o pagamento foi encerrado. Você pode gerar outro código se ainda houver estoque.'
                    : 'Pagamento não concluído. Confira os dados ou escolha outro meio.'}
                </div>
              )}
              <form
                ref={form}
                className="checkout-contact"
                onSubmit={(event) => {
                  event.preventDefault()
                  setContactReady(true)
                }}
              >
                <h2>1. Seus dados</h2>
                <p className="checkout-note">
                  Usados para identificar o pagamento.
                </p>
                <label>
                  E-mail
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="voce@exemplo.com"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value)
                      setContactReady(false)
                    }}
                  />
                </label>
                <label>
                  CPF
                  <input
                    name="cpf"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Somente números"
                    required
                    pattern="[0-9]{11}"
                    maxLength={11}
                    value={documento}
                    onChange={(event) => {
                      setDocumento(event.target.value.replace(/\D/g, ''))
                      setContactReady(false)
                    }}
                  />
                </label>
                {!contactReady && (
                  <button type="submit" className="checkout-continue">
                    Continuar para pagamento <Icon name="arrow" size={16} />
                  </button>
                )}
              </form>
              {contactReady && (
                <section
                  className="checkout-payment"
                  aria-labelledby="payment-heading"
                >
                  <h2 id="payment-heading">2. Como você quer pagar?</h2>
                  <div
                    className="checkout-methods"
                    role="group"
                    aria-label="Meio de pagamento"
                  >
                    <button
                      type="button"
                      aria-pressed={method === 'pix'}
                      onClick={() => escolher('pix')}
                      disabled={busy}
                    >
                      <Icon name="qr" />
                      <span>
                        Pix<small>Aprovação rápida</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={method === 'cartao'}
                      onClick={() => escolher('cartao')}
                      disabled={busy || !config.public_key}
                    >
                      <Icon name="card" />
                      <span>
                        Cartão<small>Crédito à vista</small>
                      </span>
                    </button>
                    {appleAvailable && (
                      <button
                        type="button"
                        aria-pressed={method === 'apple_pay'}
                        onClick={() => escolher('apple_pay')}
                        disabled={busy}
                      >
                        <span>
                          Apple Pay<small>Sua carteira Apple</small>
                        </span>
                      </button>
                    )}
                  </div>
                  {!config.public_key && (
                    <p className="checkout-note">
                      Cartão indisponível no momento. Você pode pagar com Pix.
                    </p>
                  )}
                  <div className="checkout-method-content" aria-busy={busy}>
                    {method === 'pix' ? (
                      <>
                        <div className="checkout-pix-intro">
                          <Icon name="qr" size={28} />
                          <div>
                            <h3>Copiou. Pagou. Pediu.</h3>
                            <p>Gere o código e pague pelo app do seu banco.</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="checkout-primary"
                          disabled={busy}
                          onClick={() => enviar()}
                        >
                          {busy
                            ? 'Gerando Pix…'
                            : `Gerar Pix de ${moeda(payment.total)}`}
                          <Icon name="arrow" />
                        </button>
                      </>
                    ) : (
                      <PaymentFields
                        key={method}
                        config={config}
                        payer={payer}
                        amount={payment.total}
                        apple={method === 'apple_pay'}
                        onSubmit={enviar}
                      />
                    )}
                  </div>
                  <p className="checkout-security">
                    <Icon name="shield" size={15} /> Pagamento processado pelo
                    Mercado Pago.
                  </p>
                </section>
              )}
            </>
          )}
        </section>
        <aside className="checkout-summary" aria-label="Resumo do pedido">
          <span className="checkout-eyebrow">SUA ESCOLHA</span>
          <h2>Pedido #{pedidoId}</h2>
          {payment?.itens?.map((item, index) => (
            <div className="checkout-line" key={index}>
              <span className="checkout-qty">{item.quantidade}×</span>
              <span>{item.nome}</span>
              <strong>
                {moeda(Number(item.preco_unitario) * item.quantidade)}
              </strong>
            </div>
          ))}
          <div className="checkout-summary-total">
            <span>Total</span>
            <strong>{payment ? moeda(payment.total) : '—'}</strong>
          </div>
          <div className="checkout-pickup">
            <Icon name="location" size={20} />
            <div>
              <strong>Retirada no balcão</strong>
              <p>Depois de pagar, mostre seu QR para a equipe.</p>
            </div>
          </div>
        </aside>
      </main>
      <footer className="checkout-footer">
        SUPBAR · DO CELULAR AO BALCÃO.
      </footer>
    </div>
  )
}
