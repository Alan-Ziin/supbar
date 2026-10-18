import { useEffect } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import Dialog from './Dialog'
import Icon from './Icon'
import { EVENT_NAME } from './api'

export default function QrDialog({ pedido, onClose }) {
  useEffect(() => {
    let mounted = true,
      lock = null,
      requesting = false
    async function acquire() {
      if (
        !mounted ||
        requesting ||
        lock ||
        document.visibilityState !== 'visible' ||
        !navigator.wakeLock
      )
        return
      requesting = true
      try {
        const next = await navigator.wakeLock.request('screen')
        if (!mounted) await next.release()
        else {
          lock = next
          next.addEventListener('release', () => {
            if (lock === next) lock = null
          })
        }
      } catch {
        /* A leitura do QR funciona mesmo sem suporte a Wake Lock. */
      } finally {
        requesting = false
      }
    }
    function visibility() {
      if (document.visibilityState === 'visible') acquire()
    }
    acquire()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      mounted = false
      document.removeEventListener('visibilitychange', visibility)
      lock?.release().catch(() => {})
    }
  }, [])
  return (
    <Dialog
      title="QR de retirada"
      onClose={onClose}
      fullscreen
      className="qr-dialog"
    >
      <div className="qr-expanded-content">
        <span className="eyebrow">{EVENT_NAME}</span>
        <h2>É só mostrar no balcão.</h2>
        <p>
          Pedido <strong>#{pedido.id}</strong> · pagamento confirmado
        </p>
        <div className="qr-expanded-code">
          <QRCodeSVG
            value={pedido.codigo_retirada}
            size={320}
            level="M"
            marginSize={4}
            title={`QR de retirada do pedido ${pedido.id}`}
          />
        </div>
        <div className="qr-paid-label">
          <Icon name="check" size={16} /> Pronto para apresentar
        </div>
        <p className="qr-brightness">
          <Icon name="sparkle" size={16} /> Se necessário, aumente o brilho do
          celular.
        </p>
        <p className="qr-footnote">
          Este código permite uma retirada. Tenha seus itens conferidos pelo
          bar.
        </p>
      </div>
    </Dialog>
  )
}
