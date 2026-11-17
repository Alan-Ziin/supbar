from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import selectinload

from models.models import ItemPedido, Pedido
from src.database import Session
from src.seguranca import exigir_chave_bar
from src.services.retiradas import registrar_retirada

router = APIRouter(
    dependencies=[Depends(exigir_chave_bar)]
)
    
@router.get("/pedidos")
def consultarPedidos():
    with Session() as session:
        procurarPedidosPagos = session.query(Pedido).filter_by(status_pagamento="pago").order_by(Pedido.pago_em).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).all()
        
        resultado = []
        for p in procurarPedidosPagos:
            itens = []
            for linha in p.itens:
                itens.append({"nome": linha.produto.nome,"quantidade": linha.quantidade})
            resultado.append({"id": p.id,"pago_em": p.pago_em ,"itens": itens})

        return resultado
    
@router.get("/retirada/{codigo}")
def scanear_codigo(codigo: str):
    with Session() as session:
        pedido = session.query(Pedido).filter_by(codigo_retirada=codigo).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Falha de autenticação. Não é um QRCODE válido.")
        if pedido.status == "retirado":
            raise HTTPException(status_code=409, detail="O pedido já foi retirado")
        if pedido.status_pagamento != "pago":
            raise HTTPException(status_code=409, detail="O pagamento do pedido não está confirmado.")
        itens = []
        for i in pedido.itens:
            itens.append({"nome": i.produto.nome, "quantidade": i.quantidade})
        return {"id": pedido.id, "status": pedido.status, "itens": itens}
    
@router.post("/retirada/{codigo}")
def confirmar_retirada(codigo: str, acesso: dict = Depends(exigir_chave_bar)):
    with Session() as session:
        pedido = session.query(Pedido).filter_by(codigo_retirada=codigo).with_for_update().first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Falha de autenticação. Não é um QRCODE válido.")
        if pedido.status == "retirado":
            raise HTTPException(status_code=409, detail="O pedido já foi retirado")
        if pedido.status_pagamento != "pago":
            raise HTTPException(status_code=409, detail="O pagamento do pedido não está confirmado.")

        pedido.status = "retirado"
        pedido.retirado_em = datetime.now(timezone.utc)
        registrar_retirada(session, pedido, acesso)
        session.commit()

        return {"id":pedido.id,"status": pedido.status}
    
@router.get("/bar/verificar")
def verificar_chave():
    return {"ok": True}

