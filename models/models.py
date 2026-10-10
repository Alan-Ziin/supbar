from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Numeric, Boolean
from sqlalchemy.orm import declarative_base, relationship
from pydantic import BaseModel, Field
from decimal import Decimal
import uuid

Base = declarative_base()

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
    referencia_checkout = Column(String(36), unique=True, index=True, default=lambda: str(uuid.uuid4()))
    checkout_iniciado = Column(Boolean, default=False)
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

    id = Column(Integer, primary_key=True, index=True)
    nome = Column(String(100))
    preco = Column(Numeric(10, 2))
    tipo = Column(String(50))
    disponivel = Column(Boolean)

class NovoItem(BaseModel):
    nome: str
    preco: Decimal = Field(gt=0, max_digits=8, decimal_places=2)
    tipo: str
    disponivel: bool
    

class ItemCarrinho(BaseModel):
    item_id: int
    quantidade: int = Field(gt=0, le=20)

class ListaPedido(BaseModel):
    uuid_client: str
    itens: list[ItemCarrinho] = Field(min_length=1, max_length=20)
