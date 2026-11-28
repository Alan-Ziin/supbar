import Icon from '../Icon'
import { CountForm, RecipeForm } from './StockForms'
import { ESTADOS, estadoDoProduto, rotuloDoEstado } from './stockStatus'

export default function StockCard({
  product,
  products,
  blocked,
  onSave,
  showType,
}) {
  const estado = estadoDoProduto(product)
  const combo = product.tipo === 'Combos'
  const total = product.quantidade
  const reservadoPct =
    total > 0 ? Math.min(100, Math.round((product.reservado / total) * 100)) : 0
  const receita = product.componentes
    .map((componente) => {
      const item = products.find((p) => p.id === componente.item_id)
      return `${componente.quantidade}× ${item ? item.nome : `#${componente.item_id}`}`
    })
    .join(', ')
  return (
    <article
      className={`ops-card stock-product is-${estado}${
        product.disponivel ? '' : ' is-paused'
      }`}
    >
      <header className="stock-product-head">
        <div>
          {showType && <span className="ops-eyebrow">{product.tipo}</span>}
          <h3>{product.nome}</h3>
        </div>
        <div className="stock-badges">
          <span className={`stock-state is-${estado}`}>
            <Icon name={ESTADOS[estado].icon} size={14} />
            {rotuloDoEstado(product)}
          </span>
          {!product.disponivel && (
            <span className="stock-state is-pausado">
              <Icon name="pause" size={14} />
              Pausado no cardápio
            </span>
          )}
        </div>
      </header>
      <dl className="stock-figures">
        <div className="stock-figure-free">
          <dt>{combo ? 'Combos disponíveis' : 'Livre para vender'}</dt>
          <dd className={product.livre === null ? 'is-text' : undefined}>
            {product.livre ?? 'Sem controle'}
          </dd>
        </div>
        {!combo && (
          <div>
            <dt>Em estoque</dt>
            <dd>{product.quantidade ?? 'Não configurado'}</dd>
          </div>
        )}
        {!combo && (
          <div>
            <dt>Reservado</dt>
            <dd>{product.reservado}</dd>
          </div>
        )}
      </dl>
      {!combo && total > 0 && (
        <div
          className="stock-bar"
          role="img"
          aria-label={`${product.livre} livres e ${product.reservado} reservados, de ${total} em estoque`}
        >
          <span
            className="stock-bar-free"
            style={{ width: `${100 - reservadoPct}%` }}
          />
          <span
            className="stock-bar-reserved"
            style={{ width: `${reservadoPct}%` }}
          />
        </div>
      )}
      {combo && receita && (
        <p className="stock-recipe-summary">Monta com {receita}</p>
      )}
      <details>
        <summary>
          <Icon name={combo ? 'bag' : 'plus'} size={18} />
          {combo ? 'Configurar composição' : 'Contar ou repor estoque'}
        </summary>
        {combo ? (
          <RecipeForm
            product={product}
            products={products}
            busy={blocked}
            onSave={onSave}
          />
        ) : (
          <CountForm product={product} busy={blocked} onSave={onSave} />
        )}
      </details>
    </article>
  )
}
