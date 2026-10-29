import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'

export default function Dialog({
  title,
  children,
  onClose,
  className = '',
  fullscreen = false,
  closeDisabled = false,
}) {
  const panel = useRef(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const root = panel.current
    root?.focus()
    function handleKey(event) {
      if (event.key === 'Escape') close.current()
      if (event.key !== 'Tab') return
      const focusable = [
        ...root.querySelectorAll(
          'button:not(:disabled), a[href], input:not(:disabled), textarea, [tabindex="0"]'
        ),
      ].filter((node) => node.getClientRects().length)
      if (!focusable.length) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = focusable[0],
        last = focusable.at(-1)
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === root)
      ) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || document.activeElement === root)
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', handleKey)
      previous?.focus?.()
    }
  }, [])
  return createPortal(
    <div
      className={`dialog-backdrop${fullscreen ? ' is-fullscreen' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          // Evita que o clique retire o foco devolvido ao botão de abertura.
          event.preventDefault()
          onClose()
        }
      }}
    >
      <section
        className={`dialog-panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panel}
      >
        <div className="dialog-top">
          <span>{title}</span>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Fechar"
            disabled={closeDisabled}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </div>,
    document.body
  )
}
