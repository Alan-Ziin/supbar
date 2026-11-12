let sdkPromise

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
