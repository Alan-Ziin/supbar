import { useMemo, useState } from 'react'
import Icon from '../Icon'
import OperationNotice from './OperationNotice'
import ProductArt from '../ProductArt'
import { normalizarBusca } from '../cart'
import './products.css'

const money = (value) =>
  Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const SITUACOES = [
  { chave: '', rotulo: 'Todos' },
  { chave: 'disponivel', rotulo: 'Disponíveis' },
  { chave: 'pausado', rotulo: 'Pausados' },
  { chave: 'sem_foto', rotulo: 'Sem foto' },
]

function correspondeSituacao(produto, situacao) {
  if (situacao === 'disponivel') return produto.disponivel
  if (situacao === 'pausado') return !produto.disponivel
  if (situacao === 'sem_foto') return !produto.imagem_url
  return true
}

function ProductRow({
  produto,
  editando,
  bloqueado,
  editandoId,
  pendente,
  mostrarCategoria,
  onEdit,
  onAvailability,
  onDelete,
  onImage,
}) {
  return (
    <li
      className={`ops-card ops-product${produto.disponivel ? '' : ' is-paused'}${
        editando ? ' is-editing' : ''
      }`}
    >
      <span className="ops-product-icon" aria-hidden="true">
        {produto.imagem_url ? (
          <ProductArt item={produto} />
        ) : (
          <span className="ops-photo-empty">
            <Icon name="camera" size={20} />
            <small>Sem foto</small>
          </span>
        )}
      </span>
      <div className="ops-product-main">
        {mostrarCategoria && (
          <span className="ops-product-category">{produto.tipo}</span>
        )}
        <h3 className="ops-product-name">{produto.nome}</h3>
        <span
          className={`ops-product-status${produto.disponivel ? '' : ' is-paused'}`}
        >
          <i aria-hidden="true" />
          {produto.disponivel ? 'Disponível' : 'Indisponível'}
        </span>
        {editando && (
          <span className="ops-product-editing">Editando agora</span>
        )}
      </div>
      <strong className="ops-product-price">{money(produto.preco)}</strong>
      <div className="ops-product-actions">
        <button
          className="ops-switch"
          type="button"
          data-on={produto.disponivel}
          disabled={bloqueado || editandoId !== null || pendente}
          onClick={() => onAvailability(produto)}
          aria-label={`${produto.disponivel ? 'Pausar' : 'Disponibilizar'} ${produto.nome}`}
          title={produto.disponivel ? 'Pausar' : 'Disponibilizar'}
        >
          <span className="ops-switch-track" aria-hidden="true">
            <span className="ops-switch-thumb" />
          </span>
        </button>
        <button
          className="ops-button ops-button-outline ops-product-edit"
          type="button"
          disabled={bloqueado || pendente}
          onClick={() => onEdit(produto)}
          aria-label={`Editar ${produto.nome}`}
        >
          Editar
        </button>
        <button
          className="ops-button ops-button-outline ops-icon-button"
          type="button"
          disabled={bloqueado || pendente}
          onClick={() => onImage(produto)}
          aria-label={`Gerenciar foto de ${produto.nome}`}
          title="Foto"
        >
          <Icon name="camera" size={20} />
        </button>
        <button
          className={`ops-button ops-button-outline ${
            pendente
              ? 'ops-product-recheck'
              : 'ops-icon-button ops-button-danger-outline'
          }`}
          type="button"
          disabled={bloqueado}
          onClick={() => onDelete(produto)}
          aria-label={`${pendente ? 'Conferir exclusão de' : 'Excluir'} ${produto.nome}`}
          title={pendente ? 'Conferir exclusão' : 'Excluir'}
        >
          <Icon name={pendente ? 'refresh' : 'trash'} size={18} />
          {pendente && 'Conferir exclusão'}
        </button>
      </div>
    </li>
  )
}

function ProductPreview({ formulario, produto }) {
  const item = {
    nome: formulario.nome,
    tipo: formulario.tipo,
    imagem_url: produto?.imagem_url || null,
  }
  const preco = Number(formulario.preco)
  return (
    <div className="ops-preview" aria-hidden="true">
      <span className="ops-eyebrow">COMO O CLIENTE VÊ</span>
      <div className="ops-preview-card">
        <span className="ops-preview-art">
          <ProductArt item={item} />
        </span>
        <div>
          <strong>{formulario.nome.trim() || 'Nome do produto'}</strong>
          <small>{formulario.tipo || 'Categoria'}</small>
          {!formulario.disponivel && <small>Pausado no cardápio</small>}
        </div>
        <b>{money(Number.isFinite(preco) ? preco : 0)}</b>
      </div>
    </div>
  )
}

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
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('')
  const [situacao, setSituacao] = useState('')
  const editado = produtos.find((produto) => produto.id === editandoId)

  const contagem = useMemo(
    () => ({
      '': produtos.length,
      disponivel: produtos.filter((p) => p.disponivel).length,
      pausado: produtos.filter((p) => !p.disponivel).length,
      sem_foto: produtos.filter((p) => !p.imagem_url).length,
    }),
    [produtos]
  )
  const categoriasPresentes = useMemo(() => {
    const presentes = new Set(produtos.map((produto) => produto.tipo))
    return [
      ...categorias.filter((nome) => presentes.has(nome)),
      ...[...presentes].filter((nome) => !categorias.includes(nome)),
    ]
  }, [produtos, categorias])
  // Um filtro que ficou sem itens (ao pausar ou subir uma foto) sai sozinho.
  const situacaoAtiva = situacao && contagem[situacao] > 0 ? situacao : ''
  const categoriaAtiva = categoriasPresentes.includes(categoria)
    ? categoria
    : ''
  const visiveis = produtos.filter(
    (produto) =>
      normalizarBusca(produto.nome).includes(normalizarBusca(busca)) &&
      (!categoriaAtiva || produto.tipo === categoriaAtiva) &&
      correspondeSituacao(produto, situacaoAtiva)
  )
  const filtrando = Boolean(busca || categoriaAtiva || situacaoAtiva)
  const agrupar = !filtrando && categoriasPresentes.length > 1
  const grupos = agrupar
    ? categoriasPresentes
        .map((nome) => ({
          nome,
          itens: visiveis.filter((produto) => produto.tipo === nome),
        }))
        .filter((grupo) => grupo.itens.length)
    : [{ nome: null, itens: visiveis }]
  const comFoto = produtos.length - contagem.sem_foto

  function limparFiltros() {
    setBusca('')
    setCategoria('')
    setSituacao('')
  }

  const linha = (produto, mostrarCategoria) => (
    <ProductRow
      key={produto.id}
      produto={produto}
      editando={produto.id === editandoId}
      bloqueado={bloqueado}
      editandoId={editandoId}
      pendente={pendingDeletions.has(produto.id)}
      mostrarCategoria={mostrarCategoria}
      onEdit={onEdit}
      onAvailability={onAvailability}
      onDelete={onDelete}
      onImage={onImage}
    />
  )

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
                : `Editar: ${editado?.nome ?? `produto #${editandoId}`}`}
            </h2>
            <p>
              {editandoId === null
                ? 'Uma nova escolha para a próxima rodada.'
                : 'Ajuste os dados e salve as alterações.'}
            </p>
          </div>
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
                <span className="ops-money">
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
                </span>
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
                  {categorias.map((nome) => (
                    <option key={nome} value={nome}>
                      {nome}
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
            <ProductPreview formulario={formulario} produto={editado} />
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
            {!carregandoLista && !erroLista && produtos.length > 0 && (
              <p className="ops-products-meta">
                {comFoto} de {produtos.length} com foto
              </p>
            )}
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
          <>
            <div className="ops-products-toolbar">
              <div className="ops-products-search">
                <label htmlFor="busca-produto">Pesquisar produtos</label>
                <input
                  id="busca-produto"
                  type="search"
                  placeholder="Digite o nome do produto"
                  maxLength={100}
                  value={busca}
                  onChange={(event) => setBusca(event.target.value)}
                />
              </div>
              {categoriasPresentes.length > 1 && (
                <div
                  className="ops-chips"
                  role="group"
                  aria-label="Filtrar por categoria"
                >
                  <button
                    type="button"
                    className="ops-chip"
                    aria-pressed={!categoriaAtiva}
                    onClick={() => setCategoria('')}
                  >
                    Todas as categorias
                  </button>
                  {categoriasPresentes.map((nome) => (
                    <button
                      key={nome}
                      type="button"
                      className="ops-chip"
                      aria-pressed={categoriaAtiva === nome}
                      onClick={() => setCategoria(nome)}
                    >
                      {nome}
                    </button>
                  ))}
                </div>
              )}
              {(contagem.pausado > 0 || contagem.sem_foto > 0) && (
                <div
                  className="ops-chips"
                  role="group"
                  aria-label="Filtrar por situação"
                >
                  {SITUACOES.filter(
                    (item) => !item.chave || contagem[item.chave] > 0
                  ).map((item) => (
                    <button
                      key={item.chave || 'todos'}
                      type="button"
                      className={`ops-chip${item.chave ? ` is-${item.chave}` : ''}`}
                      aria-pressed={situacaoAtiva === item.chave}
                      onClick={() => setSituacao(item.chave)}
                    >
                      {item.chave && (
                        <span className="ops-chip-dot" aria-hidden="true" />
                      )}
                      {item.rotulo}
                      <strong>{contagem[item.chave]}</strong>
                    </button>
                  ))}
                </div>
              )}
              <p className="ops-products-count" aria-live="polite">
                {visiveis.length} de {produtos.length} produtos
              </p>
              {editandoId !== null && (
                <p className="ops-products-hint">
                  Termine ou cancele a edição para pausar ou disponibilizar
                  produtos.
                </p>
              )}
            </div>
            {visiveis.length === 0 && (
              <div className="ops-card ops-empty">
                <h3>Nenhum produto nesses filtros.</h3>
                <button
                  className="ops-button ops-button-outline"
                  type="button"
                  onClick={limparFiltros}
                >
                  Limpar filtros
                </button>
              </div>
            )}
            {grupos.map((grupo) => (
              <div
                className="ops-product-group"
                key={grupo.nome ?? 'todos'}
                role={grupo.nome ? 'group' : undefined}
                aria-label={grupo.nome || undefined}
              >
                {grupo.nome && (
                  <p className="ops-group-title">
                    {grupo.nome} <span>{grupo.itens.length}</span>
                  </p>
                )}
                <ul className="ops-products">
                  {grupo.itens.map((produto) => linha(produto, !grupo.nome))}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  )
}
