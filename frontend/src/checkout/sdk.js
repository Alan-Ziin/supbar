import { loadMercadoPago } from '@mercadopago/sdk-js'

let sdkPromise
let instancia
let chavePublica
let dispositivoPromise
let recuperarSdk = false

export function prepararDispositivo() {
  const atual = identificarDispositivo()
  if (atual) return Promise.resolve(atual)
  if (dispositivoPromise) return dispositivoPromise
  dispositivoPromise = new Promise((resolve) => {
    const script = document.createElement('script')
    let intervalo
    let prazo
    let concluido = false
    function concluir(id) {
      if (concluido) return
      concluido = true
      clearInterval(intervalo)
      clearTimeout(prazo)
      script.onload = null
      script.onerror = null
      if (!id) script.remove()
      resolve(id)
    }
    function conferir() {
      const id = identificarDispositivo()
      if (id) concluir(id)
    }
    try {
      // O SDK atual usa um perfil interno. Este coletor documentado disponibiliza
      // o identificador para o cabeçalho enviado pelo nosso backend.
      script.src = 'https://www.mercadopago.com/v2/security.js'
      script.async = true
      script.setAttribute('view', 'checkout')
      script.onload = conferir // O identificador pode aparecer depois do onload.
      script.onerror = () => concluir(undefined)
      intervalo = setInterval(conferir, 50)
      prazo = setTimeout(() => concluir(identificarDispositivo()), 8000)
      document.head.appendChild(script)
    } catch {
      concluir(undefined)
    }
  }).finally(() => {
    dispositivoPromise = null
  })
  return dispositivoPromise
}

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
    let script
    let concluido = false
    const timer = setTimeout(falhou, 20000)
    function falhou() {
      if (concluido) return
      concluido = true
      clearTimeout(timer)
      script?.removeEventListener('load', carregou)
      script?.removeEventListener('error', falhou)
      script?.remove()
      recuperarSdk = true
      reject(
        new Error('Não foi possível carregar o pagamento. Tente novamente.')
      )
    }
    function carregou() {
      if (concluido) return
      if (!window.MercadoPago) return falhou()
      concluido = true
      clearTimeout(timer)
      script?.removeEventListener('load', carregou)
      script?.removeEventListener('error', falhou)
      resolve(window.MercadoPago)
    }
    try {
      script = document.querySelector('script[src="https://sdk.mercadopago.com/js/v2"]')
      if (script) {
        // O script do HTML pode ter terminado antes de o React iniciar.
        if (script.dataset.estado === 'falhou' || script.dataset.estado === 'pronto') {
          falhou()
          return
        }
        script.addEventListener('load', carregou)
        script.addEventListener('error', falhou)
      } else if (!recuperarSdk) {
        const carregamento = loadMercadoPago()
        script = document.querySelector('script[src="https://sdk.mercadopago.com/js/v2"]')
        carregamento.then(carregou, falhou)
      } else {
        // O pacote 0.0.3 guarda a Promise rejeitada. Uma tentativa manual após
        // falha recarrega o mesmo SDK para manter o botão de recuperação útil.
        script = document.createElement('script')
        script.src = 'https://sdk.mercadopago.com/js/v2'
        script.async = true
        script.onload = carregou
        script.onerror = falhou
        document.head.appendChild(script)
      }
    } catch {
      falhou()
    }
  }).catch((erro) => {
    sdkPromise = null
    throw erro
  })
  return sdkPromise
}
