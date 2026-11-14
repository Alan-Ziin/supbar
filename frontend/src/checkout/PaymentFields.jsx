import { useEffect, useId, useRef, useState } from 'react'
import { carregarMercadoPago } from './sdk'

export default function PaymentFields({
  config,
  amount,
  payer,
  apple = false,
  onSubmit,
}) {
  const id = `mp-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const submit = useRef(onSubmit)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    submit.current = onSubmit
  }, [onSubmit])
  useEffect(() => {
    let cancelled = false
    let controller
    async function montar() {
      try {
        const MercadoPago = await carregarMercadoPago()
        if (cancelled) return
        const mp = new MercadoPago(config.public_key, { locale: 'pt-BR' })
        if (apple) {
          const wallet = config.apple_pay
          controller = await mp.quickCheckout().create(id, {
            checkoutTypes: ['applePay'],
            applePay: {
              paymentRequest: {
                countryCode: 'BR',
                currencyCode: 'BRL',
                merchantCapabilities: ['supports3DS'],
                supportedNetworks: ['visa', 'masterCard'],
                total: { label: 'SUPBAR', amount: Number(amount).toFixed(2) },
              },
              sessionRequest: {
                id: wallet.certificate_hash,
                merchantIdentifier: wallet.merchant_id,
                domainName: wallet.domain,
                displayName: 'SUPBAR',
                initiative: 'web',
                initiativeContext: wallet.domain,
              },
              customization: {
                buttonStyle: 'black',
                buttonType: 'pay',
                locale: 'pt-BR',
              },
              callbacks: {
                onReady: () => {
                  if (!cancelled) setReady(true)
                },
                onTokenGenerated: (token, _bin, paymentMethodId) => {
                  if (!cancelled)
                    return submit.current({
                      token,
                      payment_method_id: paymentMethodId,
                    })
                },
                onCancel: () => {},
                onError: () => {
                  if (!cancelled)
                    setError('Apple Pay indisponível. Tente cartão ou Pix.')
                },
              },
            },
          })
        } else {
          controller = await mp.bricks().create('cardPayment', id, {
            initialization: { amount: Number(amount), payer },
            customization: {
              visual: {
                style: {
                  theme: 'default',
                  // Os campos do cartão ficam em iframes do Mercado Pago: o CSS
                  // do site não alcança, só estas variáveis.
                  customVariables: {
                    baseColor: '#0e0e0e',
                    baseColorFirstVariant: '#2b2b2b',
                    baseColorSecondVariant: '#ffe6f1',
                    textPrimaryColor: '#0e0e0e',
                    textSecondaryColor: '#5f5f59',
                    inputBackgroundColor: '#ffffff',
                    formBackgroundColor: '#ffffff',
                    outlinePrimaryColor: '#0e0e0e',
                    outlineSecondaryColor: '#5f5f59',
                    buttonTextColor: '#ffffff',
                    errorColor: '#c4161f',
                    borderRadiusSmall: '3px',
                    borderRadiusMedium: '4px',
                    borderRadiusLarge: '6px',
                  },
                },
              },
              paymentMethods: {
                minInstallments: 1,
                maxInstallments: 1,
                types: { excluded: ['debit_card'] },
              },
            },
            callbacks: {
              onReady: () => {
                if (!cancelled) setReady(true)
              },
              onSubmit: (data, extra) => {
                if (cancelled) return Promise.resolve()
                if (
                  extra?.paymentTypeId &&
                  extra.paymentTypeId !== 'credit_card'
                ) {
                  return Promise.reject(
                    new Error('Escolha um cartão de crédito.')
                  )
                }
                return submit.current({
                  token: data.token,
                  payment_method_id: data.payment_method_id,
                  installments: 1,
                  payer: data.payer,
                })
              },
              onError: () => {
                if (!cancelled)
                  setError('Confira os dados do cartão ou tente novamente.')
              },
            },
          })
        }
        if (cancelled) controller?.unmount?.()
      } catch {
        if (!cancelled)
          setError('Não foi possível carregar este meio de pagamento.')
      }
    }
    montar()
    return () => {
      cancelled = true
      controller?.unmount?.()
    }
  }, [id, config, amount, payer, apple, attempt])
  return (
    <>
      {!ready && !error && (
        <p role="status" className="checkout-note">
          Carregando pagamento seguro…
        </p>
      )}
      <div id={id} className="checkout-sdk" />
      {error && (
        <div role="alert" className="checkout-alert">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setError('')
              setReady(false)
              setAttempt((value) => value + 1)
            }}
          >
            Recarregar formulário
          </button>
        </div>
      )}
    </>
  )
}
