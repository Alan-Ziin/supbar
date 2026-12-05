let sdkPromise
let instancia
let chavePublica

export async function inicializarMercadoPago(publicKey) {
  const MercadoPago = await carregarMercadoPago()
  if (!instancia || chavePublica !== publicKey) {
    instancia = new MercadoPago(publicKey, { locale: 'pt-BR' })
    chavePublica = publicKey
  }
  return instancia
}

export function identificarDispositivo() {
  const id = window.MP_DEVICE_SESSION_ID
  // O SDK pode estar bloqueado ou ainda coletando. Nunca inventar um identificador.
  if (typeof id !== 'string' || !id || id.length > 256 || /[^\x21-\x7e]/.test(id))
    return undefined
  return id
}

export function carregarMercadoPago() {
  if (window.MercadoPago) return Promise.resolve(window.MercadoPago)
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://sdk.mercadopago.com/js/v2'
    script.async = true
    const timer = setTimeout(falhou, 20000)
    function falhou() {
      clearTimeout(timer)
      script.remove()
      sdkPromise = null
      reject(
        new Error('Não foi possível carregar o pagamento. Tente novamente.')
      )
    }
    script.onload = () => {
      clearTimeout(timer)
      if (window.MercadoPago) resolve(window.MercadoPago)
      else falhou()
    }
    script.onerror = falhou
    document.head.appendChild(script)
  })
  return sdkPromise
}
