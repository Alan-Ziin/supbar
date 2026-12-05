from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Numeric, Boolean, text, Text, JSON, CheckConstraint
from sqlalchemy.orm import declarative_base, relationship
from pydantic import BaseModel, Field, model_validator
from decimal import Decimal
import uuid
from typing import Literal
from datetime import datetime, timezone

Base = declarative_base()
MAX_UNIDADES_PEDIDO = 10

class Client(Base):
    __tablename__ = "clients"

    id = Column(Integer, primary_key=True, index=True)
    uuid = Column(String(36), unique=True, index=True)

class Pedido(Base):
    __tablename__= "pedidos"

    id = Column(Integer, primary_key=True, index=True)
    client_id = Column(Integer, ForeignKey("clients.id"))
    status = Column(String(20))
    created_at = Column(DateTime(timezone=True))
    status_pagamento = Column(String(20))
    id_pagamento_externo = Column(String(50))
    chave_idempotencia_pix = Column(String(50), default=lambda: str(uuid.uuid4()))
    pago_em = Column(DateTime(timezone=True))
    itens = relationship("ItemPedido") # dado um pedido, entrega a lista de linhas de item_pedido dele.
    codigo_retirada = Column(String(36), unique=True)
    retirado_em = Column(DateTime(timezone=True))
    total = Column(Numeric(10, 2))

class ItemPedido(Base):
    __tablename__= "item_pedido"

    id = Column(Integer, primary_key=True, index=True)
    pedido_id = Column(Integer, ForeignKey("pedidos.id"))
    item_cardapio = Column(Integer, ForeignKey("cardapio.id"))
    quantidade = Column(Integer)
    produto = relationship("Cardapio") #substitui o session.get(Cardapio, linha.item_cardapio)
    preco_unitario = Column(Numeric(10, 2))

class Cardapio(Base):
    __tablename__="cardapio"
    __table_args__ = (
        CheckConstraint("estoque_reservado >= 0", name="ck_estoque_reservado"),
        CheckConstraint("estoque_quantidade IS NULL OR estoque_quantidade >= estoque_reservado", name="ck_estoque_saldo"),
    )

    id = Column(Integer, primary_key=True, index=True)
    nome = Column(String(100))
    preco = Column(Numeric(10, 2))
    tipo = Column(String(50))
    disponivel = Column(Boolean)
    estoque_quantidade = Column(Integer, nullable=True)
    estoque_reservado = Column(Integer, nullable=False, default=0, server_default=text("0"))
    estoque_versao = Column(Integer, nullable=False, default=0, server_default=text("0"))
    imagem_url = Column(String(1024), nullable=True)
    imagem_public_id = Column(String(255), nullable=True)
    excluido = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )

class NovoItem(BaseModel):
    nome: str
    preco: Decimal = Field(gt=0, max_digits=8, decimal_places=2)
    tipo: Literal["Bebidas", "Combos", "Outros"]
    disponivel: bool
    

class ItemCarrinho(BaseModel):
    item_id: int
    quantidade: int = Field(gt=0, le=MAX_UNIDADES_PEDIDO)

class ListaPedido(BaseModel):
    uuid_client: str
    itens: list[ItemCarrinho] = Field(min_length=1, max_length=MAX_UNIDADES_PEDIDO)

    @model_validator(mode="after")
    def limitar_unidades(self):
        if sum(item.quantidade for item in self.itens) > MAX_UNIDADES_PEDIDO:
            raise ValueError(f"O pedido pode ter no máximo {MAX_UNIDADES_PEDIDO} unidades no total.")
        return self

class Bartender(Base):
    __tablename__ = "bartenders"

    id = Column(Integer, primary_key=True, index=True)
    nome = Column(String(80), nullable=False)
    sobrenome = Column(String(100), nullable=False)
    login = Column(String(120), nullable=False, unique=True, index=True)
    senha_hash = Column(String(255), nullable=False)
    ativo = Column(Boolean, nullable=False, default=True)
    criado_em = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    
class SessaoBartender(Base):
    __tablename__ = "sessoes_bartenders"

    token_hash = Column(String(64), primary_key=True)
    bartender_id = Column(
        Integer,
        ForeignKey("bartenders.id"),
        nullable=False,
        index=True,
    )
    expira_em = Column(
        DateTime(timezone=True),
        nullable=False,
        index=True,
    )

class SessaoDono(Base):
    __tablename__ = "sessoes_dono"

    token_hash = Column(String(64), primary_key=True)
    chave_hash = Column(String(64), nullable=False)
    expira_em = Column(DateTime(timezone=True), nullable=False, index=True)


class TentativaPagamento(Base):
    """Uma tentativa por chave; nenhum dado bruto de cartão é persistido."""
    __tablename__ = "tentativas_pagamento"

    id = Column(String(36), primary_key=True)
    pedido_id = Column(Integer, ForeignKey("pedidos.id"), nullable=False, index=True)
    metodo = Column(String(20), nullable=False)
    fingerprint = Column(String(64), nullable=False)
    estado = Column(String(24), nullable=False, default="enviando")
    order_id = Column(String(50), unique=True)
    qr_code = Column(Text)
    estoque_reserva = Column(JSON, nullable=True)
    estoque_estado = Column(String(20), nullable=True)
    estoque_revisado_em = Column(DateTime(timezone=True), nullable=True)
    pix_limite_em = Column(DateTime(timezone=True), nullable=True)
    # Registro durável do envio ao Mercado Pago, gravado e confirmado ANTES do POST.
    # Em tentativas novas, envio_iniciado_em vazio significa que o envio não começou.
    # envio_responsavel = chamada que assumiu o envio; só ela decide o desfecho.
    # envio_concluido_em >= envio_iniciado_em = a chamada responsável terminou.
    envio_iniciado_em = Column(DateTime(timezone=True), nullable=True)
    envio_responsavel = Column(String(36), nullable=True)
    envio_concluido_em = Column(DateTime(timezone=True), nullable=True)
    # Itens e identificação enviados na primeira chamada; reaproveitados nas retomadas.
    # Não contém token de cartão. Vazio nas tentativas anteriores à atualização.
    dados_integracao = Column(JSON, nullable=True)
    # Dados informados no checkout; nunca número de cartão, CVV ou token.
    pagador_email = Column(String(254), nullable=True)
    pagador_documento_tipo = Column(String(4), nullable=True)
    pagador_documento = Column(String(14), nullable=True)
    criado_em = Column(DateTime(timezone=True), nullable=False,
                       default=lambda: datetime.now(timezone.utc))
    atualizado_em = Column(DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc))


class RegistroRetirada(Base):
    """Snapshot da entrega, gravado na mesma transação que encerra o pedido."""
    __tablename__ = "registros_retirada"

    id = Column(Integer, primary_key=True)
    pedido_id = Column(Integer, ForeignKey("pedidos.id"), nullable=False, unique=True)
    bartender_id = Column(Integer, ForeignKey("bartenders.id"), nullable=True, index=True)
    bartender_nome = Column(String(181), nullable=True)
    bartender_login = Column(String(120), nullable=True)
    origem = Column(String(20), nullable=False)
    retirado_em = Column(DateTime(timezone=True), nullable=False)
    total = Column(Numeric(10, 2), nullable=False)
    id_pagamento_externo = Column(String(50), nullable=True)
    pagador_email = Column(String(254), nullable=True)
    pagador_documento_tipo = Column(String(4), nullable=True)
    pagador_documento = Column(String(14), nullable=True)
    itens = Column(JSON, nullable=False)


class ImagemParaExcluir(Base):
    """Fila persistente: troca confirmada não depende da limpeza do provedor."""
    __tablename__ = "imagens_para_excluir"

    cloud_name = Column(String(128), primary_key=True)
    public_id = Column(String(255), primary_key=True)
    executar_apos = Column(DateTime(timezone=True), nullable=False, index=True)


class ComponenteCombo(Base):
    __tablename__ = "componentes_combo"
    __table_args__ = (CheckConstraint("quantidade > 0 AND quantidade <= 100", name="ck_componente_quantidade"),)
    combo_id = Column(Integer, ForeignKey("cardapio.id"), primary_key=True)
    componente_id = Column(Integer, ForeignKey("cardapio.id"), primary_key=True)
    quantidade = Column(Integer, nullable=False)


class MovimentoEstoque(Base):
    __tablename__ = "movimentos_estoque"
    id = Column(Integer, primary_key=True)
    produto_id = Column(Integer, ForeignKey("cardapio.id"), nullable=False, index=True)
    produto_nome = Column(String(100), nullable=False)
    pedido_id = Column(Integer, ForeignKey("pedidos.id"), nullable=True)
    tentativa_id = Column(String(36), ForeignKey("tentativas_pagamento.id"), nullable=True)
    motivo = Column(String(32), nullable=False)
    saldo_delta = Column(Integer, nullable=False)
    reserva_delta = Column(Integer, nullable=False)
    saldo_apos = Column(Integer, nullable=True)
    reservado_apos = Column(Integer, nullable=False)
    observacao = Column(String(200), nullable=True)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class FestaVendas(Base):
    """Janela de relatório; não modifica pedidos, estoque ou pagamentos."""
    __tablename__ = "festas_vendas"

    id = Column(String(36), primary_key=True)
    nome = Column(String(120), nullable=False)
    inicio_em = Column(DateTime(timezone=True), nullable=False, index=True)
    fim_em = Column(DateTime(timezone=True), nullable=True)
    cancelada_em = Column(DateTime(timezone=True), nullable=True)
    criado_em = Column(DateTime(timezone=True), nullable=False,
                       default=lambda: datetime.now(timezone.utc))
    criacao_hash = Column(String(64), nullable=False)
    versao = Column(Integer, nullable=False, default=0)
