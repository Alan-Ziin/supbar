import Icon from '../Icon'
import OperationNotice from './OperationNotice'
import ProductArt from '../ProductArt'

const money = (value) =>
  Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function OwnerProducts({
  produtos,
  formulario,
  categorias,
  editandoId,
  bloqueado,
  ocupado,
  carregandoLista,
  erroLista,
  onSubmit,
  onChange,
  onCancel,
  onEdit,
  onAvailability,
  onDelete,
  onImage,
  pendingDeletions,
  onRefresh,
}) {
  return (
    <div className="ops-owner-grid">
      <section
        className="ops-card ops-product-editor"
        aria-labelledby="product-editor-title"
      >
        <div className="ops-card-heading">
          <div>
            <span className="ops-eyebrow">NO CARDÁPIO</span>
            <h2 id="product-editor-title">
              {editandoId === null
                ? 'Cadastrar produto'
                : `Editar produto #${editandoId}`}
            </h2>
            <p>
              {editandoId === null
                ? 'Uma nova escolha para a próxima rodada.'
                : 'Ajuste os dados e salve as alterações.'}
            </p>
          </div>
          <span className="ops-card-index" aria-hidden="true">
            01
          </span>
        </div>
        <form onSubmit={onSubmit} aria-busy={ocupado}>
          <fieldset disabled={bloqueado || pendingDeletions.has(editandoId)}>
            <legend className="staff-sr-only">Dados do produto</legend>
            <label className="ops-field" htmlFor="nome-produto">
              Nome
              <input
                id="nome-produto"
                value={formulario.nome}
                onChange={(event) => onChange('nome', event.target.value)}
                maxLength={100}
                placeholder="Nome que aparece no cardápio"
                required
              />
            </label>
            <div className="ops-field-row">
              <label className="ops-field" htmlFor="preco-produto">
                Preço (R$)
                <input
                  id="preco-produto"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="999999.99"
                  step="0.01"
                  value={formulario.preco}
                  onChange={(event) => onChange('preco', event.target.value)}
                  placeholder="0,00"
                  required
                />
              </label>
              <label className="ops-field" htmlFor="tipo-produto">
                Categoria
                <select
                  id="tipo-produto"
                  value={formulario.tipo}
                  onChange={(event) => onChange('tipo', event.target.value)}
                  required
                >
                  <option value="">Selecione</option>
                  {categorias.map((categoria) => (
                    <option key={categoria} value={categoria}>
                      {categoria}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="ops-checkbox">
              <input
                type="checkbox"
                checked={formulario.disponivel}
                onChange={(event) =>
                  onChange('disponivel', event.target.checked)
                }
              />
              <span>
                <strong>Disponível no cardápio</strong>
                <small>Desmarque para pausar as vendas deste item.</small>
              </span>
            </label>
            <div className="ops-editor-actions">
              <button className="ops-button ops-button-primary" type="submit">
                <Icon name={editandoId === null ? 'plus' : 'check'} size={18} />
                {ocupado
                  ? 'Salvando...'
                  : editandoId === null
                    ? 'Cadastrar produto'
                    : 'Salvar alterações'}
              </button>
              {editandoId !== null && (
                <button
                  className="ops-button ops-button-outline"
                  type="button"
                  onClick={onCancel}
                >
                  Cancelar edição
                </button>
              )}
            </div>
          </fieldset>
        </form>
      </section>
      <section
        className="ops-products-section"
        aria-labelledby="products-title"
        aria-busy={carregandoLista}
      >
        <div className="ops-card-heading">
          <div>
            <span className="ops-eyebrow">SUAS ESCOLHAS</span>
            <h2 id="products-title">Produtos cadastrados</h2>
          </div>
          <button
            className="ops-button ops-button-outline"
            type="button"
            disabled={bloqueado}
            onClick={onRefresh}
          >
            <Icon name="refresh" size={17} /> Atualizar lista
          </button>
        </div>
        {carregandoLista ? (
          <>
            <OperationNotice variant="loading" title="Carregando produtos...">
              Estamos buscando a lista atualizada.
            </OperationNotice>
            <div className="ops-skeletons" aria-hidden="true">
              <div className="ops-skeleton" />
              <div className="ops-skeleton" />
            </div>
          </>
        ) : erroLista ? (
          <div className="ops-card ops-empty" role="alert">
            <Icon name="info" size={32} />
            <h3>Não foi possível carregar os produtos.</h3>
            <p>{erroLista}</p>
            <button
              className="ops-button ops-button-primary"
              onClick={onRefresh}
            >
              Tentar carregar novamente
            </button>
          </div>
        ) : produtos.length === 0 ? (
          <div className="ops-card ops-empty">
            <Icon name="bag" size={36} />
            <h3>Nenhum produto cadastrado.</h3>
            <p>
              Preencha os dados de um produto para começar a montar o cardápio
              da festa.
            </p>
          </div>
        ) : (
          <ul className="ops-products">
            {produtos.map((produto) => (
              <li className="ops-card ops-product" key={produto.id}>
                <span className="ops-product-icon" aria-hidden="true">
                  <ProductArt item={produto} />
                </span>
                <div>
                  <span className="ops-product-category">{produto.tipo}</span>
                  <h3 className="ops-product-name">{produto.nome}</h3>
                  <span
                    className={`ops-product-status${produto.disponivel ? '' : ' is-paused'}`}
                  >
                    <i aria-hidden="true" />
                    {produto.disponivel ? 'Disponível' : 'Indisponível'}
                  </span>
                </div>
                <strong className="ops-product-price">
                  {money(produto.preco)}
                </strong>
                <div className="ops-product-actions">
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    disabled={bloqueado || pendingDeletions.has(produto.id)}
                    onClick={() => onImage(produto)}
                    aria-label={`Gerenciar foto de ${produto.nome}`}
                  >
                    Foto
                  </button>
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    disabled={bloqueado || pendingDeletions.has(produto.id)}
                    onClick={() => onEdit(produto)}
                    aria-label={`Editar ${produto.nome}`}
                  >
                    Editar
                  </button>
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    disabled={
                      bloqueado ||
                      editandoId !== null ||
                      pendingDeletions.has(produto.id)
                    }
                    onClick={() => onAvailability(produto)}
                    aria-label={`${produto.disponivel ? 'Pausar' : 'Disponibilizar'} ${produto.nome}`}
                  >
                    {produto.disponivel ? 'Pausar' : 'Disponibilizar'}
                  </button>
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    disabled={bloqueado}
                    onClick={() => onDelete(produto)}
                    aria-label={`${pendingDeletions.has(produto.id) ? 'Conferir exclusão de' : 'Excluir'} ${produto.nome}`}
                  >
                    <Icon
                      name={
                        pendingDeletions.has(produto.id) ? 'refresh' : 'trash'
                      }
                      size={16}
                    />
                    {pendingDeletions.has(produto.id)
                      ? 'Conferir exclusão'
                      : 'Excluir'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
