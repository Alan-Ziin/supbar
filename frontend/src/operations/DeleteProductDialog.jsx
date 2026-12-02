import { useRef, useState } from 'react'
import Dialog from '../Dialog'
import Icon from '../Icon'
import ProductArt from '../ProductArt'
import OperationNotice from './OperationNotice'
import './products.css'

const money = (value) =>
  Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function DeleteProductDialog({
  product,
  service,
  needsRecheck,
  onAttempt,
  onList,
  onSuccess,
  onBusyChange,
  onClose,
}) {
  const [phase, setPhase] = useState(needsRecheck ? 'unknown' : 'confirm')
  const [error, setError] = useState(
    needsRecheck
      ? 'Esta exclusão ainda precisa ser conferida. Consulte a lista antes de tentar excluir novamente.'
      : ''
  )
  const pending = useRef(false)
  const busy = phase === 'deleting' || phase === 'checking'

  async function checkList(failureMessage = '') {
    setPhase('checking')
    try {
      const products = await service.list()
      onList(products)
      if (!products.some((item) => item.id === product.id)) {
        onSuccess(product.id, false)
      } else {
        setPhase('retry')
        setError(
          `${failureMessage ? `${failureMessage} ` : ''}A lista foi conferida e o produto ainda está no cardápio. Você pode tentar excluir novamente.`
        )
      }
    } catch {
      setPhase('unknown')
      setError(
        'Não foi possível conferir a lista. A exclusão pode ter sido recebida. Confira sua conexão e consulte a lista antes de tentar excluir novamente.'
      )
    }
  }

  async function run(operation) {
    if (pending.current) return
    pending.current = true
    onBusyChange(true)
    try {
      await operation()
    } finally {
      pending.current = false
      onBusyChange(false)
    }
  }

  function remove() {
    if (phase !== 'confirm' && phase !== 'retry') return
    run(async () => {
      setPhase('deleting')
      setError('')
      onAttempt(product.id)
      try {
        await service.remove(product.id)
        onSuccess(product.id, true)
      } catch (failure) {
        await checkList(failure.status ? failure.message : '')
      }
    })
  }

  function close() {
    if (!pending.current) onClose()
  }
  return (
    <Dialog
      title="Excluir produto"
      className="staff-dialog ops-delete-dialog"
      onClose={close}
      closeDisabled={busy}
    >
      <span className="staff-eyebrow">CONFIRME A ALTERAÇÃO</span>
      <h2>Excluir este produto?</h2>
      <div className="ops-delete-name">
        <span className="ops-delete-thumb" aria-hidden="true">
          {product.imagem_url ? (
            <ProductArt item={product} />
          ) : (
            <Icon name="bag" size={22} />
          )}
        </span>
        <div>
          <strong>{product.nome}</strong>
          <small>
            {product.tipo} · {money(product.preco)}
          </small>
        </div>
      </div>
      <p>Ele sairá do cardápio. Os pedidos antigos serão preservados.</p>
      {error && <OperationNotice variant="error" title={error} />}
      {busy && (
        <OperationNotice
          variant="loading"
          title={
            phase === 'deleting'
              ? 'Excluindo produto...'
              : 'Conferindo a lista...'
          }
        >
          Aguarde a confirmação antes de realizar outra ação.
        </OperationNotice>
      )}
      <div className="staff-dialog-actions">
        <button
          className="ops-button ops-button-outline"
          type="button"
          onClick={close}
          disabled={busy}
        >
          {phase === 'confirm' ? 'Cancelar' : 'Voltar aos produtos'}
        </button>
        {phase === 'unknown' ? (
          <button
            className="ops-button ops-button-primary"
            type="button"
            onClick={() => run(() => checkList())}
          >
            <Icon name="refresh" size={18} /> Conferir lista
          </button>
        ) : (
          <button
            className="ops-button ops-button-danger"
            type="button"
            onClick={remove}
            disabled={busy}
          >
            <Icon name="trash" size={18} />
            {phase === 'deleting'
              ? 'Excluindo...'
              : phase === 'checking'
                ? 'Conferindo...'
                : phase === 'retry'
                  ? 'Tentar excluir novamente'
                  : 'Excluir produto'}
          </button>
        )}
      </div>
    </Dialog>
  )
}
