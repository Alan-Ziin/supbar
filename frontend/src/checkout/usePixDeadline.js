import { useEffect, useState } from 'react'

export default function usePixDeadline(payment) {
  const deadline = payment?.metodo === 'pix' ? payment.pix_limite_em : null
  const serverTime = payment?.servidor_agora
  const [clock, setClock] = useState(null)

  useEffect(() => {
    if (!deadline) return
    const expires = Date.parse(deadline)
    const receivedAt = performance.now()
    const serverNow = Date.parse(serverTime)
    const start = Number.isFinite(serverNow) ? serverNow : Date.now()
    function tick() {
      setClock({
        deadline,
        remaining: Number.isFinite(expires)
          ? Math.max(
              0,
              Math.ceil(
                (expires - start - (performance.now() - receivedAt)) / 1000
              )
            )
          : 0,
      })
    }
    const initial = setTimeout(tick, 0)
    const interval = setInterval(tick, 500)
    return () => {
      clearTimeout(initial)
      clearInterval(interval)
    }
  }, [deadline, serverTime])

  return deadline ? (clock?.deadline === deadline ? clock.remaining : 0) : null
}
