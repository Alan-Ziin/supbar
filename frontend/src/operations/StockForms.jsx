import { useState } from 'react'
import { sinal } from './stockStatus'

// Estados que o backend devolve para cobranças ainda sem conclusão.
const ESTADOS_PENDENTES = {
  preparado: 'Cobrança preparada',
  pendente: 'Aguardando pagamento',
  incerto: 'Resultado incerto',
}

export function CountForm({ product, busy, onSave }) {
  const [quantity, setQuantity] = useState(product.quantidade ?? '')
  const [reason, setReason] = useState('')
  const novo = quantity === '' ? null : Number(quantity)
  const valido = novo !== null && Number.isFinite(novo)
  const abaixo = valido && novo < product.reservado
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(`/${product.id}/quantidade`, {
          quantidade: Number(quantity),
          versao: product.versao,
          motivo: reason.trim(),
        })
      }}
    >
      <label htmlFor={`stock-count-${product.id}`}>
        Contagem atual (inclui reservado)
      </label>
      <input
        id={`stock-count-${product.id}`}
        type="number"
        inputMode="numeric"
        min={product.reservado}
        max="1000000"
        step="1"
        required
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        disabled={busy}
        aria-describedby={`stock-diff-${product.id}`}
      />
      <p
        id={`stock-diff-${product.id}`}
        className={`stock-diff${abaixo ? ' is-error' : ''}`}
        aria-live="polite"
      >
        {!valido && 'Informe o total contado, incluindo o que está reservado.'}
        {abaixo &&
          `A contagem não pode ser menor que o reservado (${product.reservado}).`}
        {valido && !abaixo && (
          <>
            {product.quantidade !== null && (
              <>
                Variação: <strong>{sinal(novo - product.quantidade)}</strong>
                {' · '}
              </>
            )}
            livre para vender ficará <strong>{novo - product.reservado}</strong>
          </>
        )}
      </p>
      <label htmlFor={`stock-reason-${product.id}`}>Motivo da contagem</label>
      <input
        id={`stock-reason-${product.id}`}
        minLength="3"
        maxLength="200"
        required
        placeholder="Ex.: carga inicial ou reposição"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        disabled={busy}
      />
      <button className="ops-button ops-button-primary" disabled={busy}>
        Salvar contagem
      </button>
    </form>
  )
}

export function RecipeForm({ product, products, busy, onSave }) {
  const [rows, setRows] = useState(() =>
    product.componentes.length
      ? product.componentes
      : [{ item_id: '', quantidade: 1 }]
  )
  const choices = products.filter(
    (item) => item.tipo !== 'Combos' && item.quantidade !== null
  )
  function change(index, field, value) {
    setRows((previous) =>
      previous.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    )
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(`/${product.id}/composicao`, {
          versao: product.versao,
          componentes: rows.map((row) => ({
            item_id: Number(row.item_id),
            quantidade: Number(row.quantidade),
          })),
        })
      }}
    >
      <p>
        Unidades usadas para montar <strong>um combo</strong>. Cadastre primeiro
        o estoque das bebidas.
      </p>
      {rows.map((row, index) => (
        <fieldset className="stock-recipe-row" key={index} disabled={busy}>
          <legend>Componente {index + 1}</legend>
          <label htmlFor={`stock-component-${product.id}-${index}`}>
            Produto
          </label>
          <select
            id={`stock-component-${product.id}-${index}`}
            value={row.item_id}
            onChange={(event) => change(index, 'item_id', event.target.value)}
            required
          >
            <option value="">Selecione uma bebida ou item</option>
            {row.item_id &&
              !choices.some((item) => item.id === Number(row.item_id)) && (
                <option value={row.item_id}>
                  Indisponível (#{row.item_id}) — substitua
                </option>
              )}
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nome}
              </option>
            ))}
          </select>
          <label htmlFor={`stock-units-${product.id}-${index}`}>
            Unidades por combo
          </label>
          <input
            id={`stock-units-${product.id}-${index}`}
            type="number"
            min="1"
            max="100"
            step="1"
            required
            value={row.quantidade}
            onChange={(event) =>
              change(index, 'quantidade', event.target.value)
            }
          />
          <button
            type="button"
            className="ops-button ops-button-outline"
            disabled={rows.length === 1}
            onClick={() =>
              setRows((previous) => previous.filter((_, i) => i !== index))
            }
          >
            Remover componente {index + 1}
          </button>
        </fieldset>
      ))}
      <div className="stock-actions">
        <button
          type="button"
          className="ops-button ops-button-outline"
          disabled={busy || rows.length >= 20}
          onClick={() =>
            setRows((previous) => [...previous, { item_id: '', quantidade: 1 }])
          }
        >
          Adicionar componente
        </button>
        <button
          className="ops-button ops-button-primary"
          disabled={busy || !choices.length}
        >
          Salvar composição
        </button>
      </div>
    </form>
  )
}

export function Pending({ item, busy, onSave }) {
  const [orderId, setOrderId] = useState(item.order_id || '')
  return (
    <form
      className="stock-pending"
      onSubmit={(event) => {
        event.preventDefault()
        onSave('/conciliar', {
          tentativa_id: item.tentativa_id,
          order_id: orderId.trim(),
        })
      }}
    >
      <h4>
        Pedido #{item.pedido_id} ·{' '}
        <span className={`stock-pending-state is-${item.estado}`}>
          {ESTADOS_PENDENTES[item.estado] || item.estado}
        </span>
      </h4>
      {!item.order_id && (
        <p>
          A resposta pode ter se perdido. Localize a cobrança no Mercado Pago
          pela referência abaixo antes de informar o ID.
        </p>
      )}
      <small>Referência: {item.referencia}</small>
      <label htmlFor={`stock-order-${item.tentativa_id}`}>
        ID da order no Mercado Pago
      </label>
      <input
        id={`stock-order-${item.tentativa_id}`}
        value={orderId}
        onChange={(event) => setOrderId(event.target.value)}
        required
        pattern="[A-Za-z0-9_-]{1,50}"
        maxLength="50"
        disabled={busy || Boolean(item.order_id)}
      />
      <button className="ops-button ops-button-outline" disabled={busy}>
        Conferir cobrança
      </button>
    </form>
  )
}
