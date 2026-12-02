import { useEffect, useRef, useState } from 'react'
import Dialog from '../Dialog'
import ProductArt from '../ProductArt'
import OperationNotice from './OperationNotice'
import Icon from '../Icon'
import './product-image.css'
import './products.css'

const tamanho = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

export default function ProductImageDialog({
  product,
  service,
  onProduct,
  onList,
  onBusyChange,
  onClose,
}) {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [previewFailed, setPreviewFailed] = useState(false)
  const objectUrl = useRef('')
  const input = useRef(null)
  const pending = useRef(false)
  const busy = ['upload', 'remove', 'check'].includes(phase)

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    },
    []
  )

  function clearFile() {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = ''
    setFile(null)
    setPreview('')
    setPreviewFailed(false)
    if (input.current) input.current.value = ''
  }

  function selectFile(event) {
    const selected = event.target.files?.[0]
    clearFile()
    setMessage('')
    setError('')
    setConfirmRemove(false)
    if (!selected) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setError(
        'Use uma foto JPEG, PNG ou WebP. Para HEIC, exporte a foto como JPEG.'
      )
      return
    }
    if (selected.size > 5 * 1024 * 1024) {
      setError('A foto deve ter no máximo 5 MB.')
      return
    }
    const url = URL.createObjectURL(selected)
    objectUrl.current = url
    setFile(selected)
    setPreview(url)
  }

  async function checkList(failureMessage = '') {
    setPhase('check')
    try {
      const products = await service.list()
      clearFile()
      onList(products)
      setPhase('idle')
      setError(
        failureMessage
          ? `${failureMessage} A lista foi atualizada; confira a foto atual antes de tentar novamente.`
          : ''
      )
      if (!failureMessage) setMessage('Foto atual conferida com o servidor.')
    } catch {
      setPhase('unknown')
      setError(
        'Não foi possível conferir a foto atual. Consulte o servidor antes de fazer outra alteração.'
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

  function update(remove = false) {
    if (busy || phase === 'unknown' || (!remove && (!file || previewFailed)))
      return
    run(async () => {
      setPhase(remove ? 'remove' : 'upload')
      setError('')
      setMessage('')
      setConfirmRemove(false)
      try {
        const data = remove
          ? await service.removeImage(product)
          : await service.uploadImage(product, file)
        clearFile()
        onProduct(data)
        setMessage(
          remove
            ? 'Foto removida. O produto continua no cardápio.'
            : 'Foto salva! Ela já está disponível no cardápio.'
        )
        setPhase('idle')
      } catch (failure) {
        if (
          !failure.status ||
          failure.status >= 500 ||
          failure.status === 409
        ) {
          await checkList(
            failure.message || 'Não foi possível confirmar a alteração.'
          )
        } else {
          setPhase('idle')
          setError(failure.message)
        }
      }
    })
  }

  return (
    <Dialog
      title={`Foto de ${product.nome}`}
      className="staff-dialog ops-photo-dialog"
      onClose={() => {
        if (!pending.current) onClose()
      }}
      closeDisabled={busy}
    >
      <h2 className="staff-sr-only">Gerenciar foto do produto</h2>
      <p className="ops-photo-intro">
        JPEG, PNG ou WebP, até 5 MB. A foto será ajustada para o cardápio.
      </p>
      <div className="ops-photo-preview">
        {preview ? (
          <img
            src={preview}
            alt="Prévia da nova foto"
            onError={() => {
              setPreviewFailed(true)
              setError(
                'Não foi possível abrir esta foto. Escolha outro arquivo.'
              )
            }}
          />
        ) : (
          <ProductArt item={product} large />
        )}
      </div>
      <p className={`ops-photo-caption${preview ? ' is-preview' : ''}`}>
        {preview
          ? 'Prévia — ainda não salva'
          : product.imagem_url
            ? 'Foto atual'
            : 'Este produto ainda não tem foto.'}
      </p>
      <label
        className={`ops-file-drop${file ? ' is-filled' : ''}${
          busy || phase === 'unknown' ? ' is-disabled' : ''
        }`}
        htmlFor="foto-produto"
      >
        <Icon name="camera" size={26} />
        <strong>
          {product.imagem_url ? 'Escolher nova foto' : 'Escolher foto'}
        </strong>
        <small>
          {file
            ? `${file.name} · ${tamanho(file.size)} — toque para trocar`
            : 'Toque para abrir a galeria ou a câmera'}
        </small>
        <input
          ref={input}
          id="foto-produto"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy || phase === 'unknown'}
          onChange={selectFile}
        />
      </label>
      {error && <OperationNotice variant="error" title={error} />}
      {message && <OperationNotice variant="success" title={message} />}
      {busy && (
        <OperationNotice
          variant="loading"
          title={
            phase === 'check'
              ? 'Conferindo foto atual…'
              : phase === 'remove'
                ? 'Removendo foto…'
                : 'Enviando foto…'
          }
        />
      )}
      {confirmRemove && (
        <div
          className="ops-photo-confirm"
          role="group"
          aria-label="Confirmar remoção da foto"
        >
          <p>Remover a foto atual? O produto e os pedidos serão preservados.</p>
          <button
            className="ops-button ops-button-outline"
            type="button"
            onClick={() => setConfirmRemove(false)}
          >
            Manter foto
          </button>
          <button
            className="ops-button ops-button-danger"
            type="button"
            onClick={() => update(true)}
          >
            Confirmar remoção
          </button>
        </div>
      )}
      <div className="staff-dialog-actions">
        <button
          className="ops-button ops-button-outline"
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          Fechar
        </button>
        {phase === 'unknown' ? (
          <button
            className="ops-button ops-button-primary"
            type="button"
            onClick={() => run(() => checkList())}
          >
            Conferir foto atual
          </button>
        ) : (
          <>
            {product.imagem_url && (
              <button
                className="ops-button ops-button-danger-outline ops-photo-remove"
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmRemove(true)
                  setMessage('')
                }}
              >
                Remover foto
              </button>
            )}
            <button
              className="ops-button ops-button-primary"
              type="button"
              disabled={busy || !file || previewFailed}
              onClick={() => update()}
            >
              Salvar foto
            </button>
          </>
        )}
      </div>
      {!file && !busy && phase !== 'unknown' && (
        <p className="ops-photo-hint">Escolha uma foto para poder salvar.</p>
      )}
    </Dialog>
  )
}
