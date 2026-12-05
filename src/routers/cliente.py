import uuid

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import selectinload

from models.models import (
    Cardapio,
    Client,
    ItemPedido,
    ListaPedido,
    Pedido,
)
from src.database import Session
from src.limites import chave_cliente, limiter
from src.services.checkout import impedir_fluxo_legado
from src.services.estoque import travar, necessidades, catalogo, sinal_publico
from src.pagamento_mp import (
    ChavePixInconsistente,
    consultar_order,
    criar_order_pix,
    criar_order_checkout
)

router = APIRouter()

@router.post("/clientes")
@limiter.limit("120/minute")  # Vários celulares no mesmo Wi-Fi compartilham o IP.
def criar_cliente(request: Request):
    my_uuid = str(uuid.uuid4())

    novo_cliente = Client(uuid=my_uuid)

    with Session() as session:
        session.add(novo_cliente) # marca o objeto para ser salvo
        session.commit() # grava no bancod

    return {"uuid": my_uuid}

@router.get("/clientes/{uuid_client}")
def consultar_uuid(uuid_client):

    with Session() as session:
        my_uuid = session.query(Client).filter_by(uuid=uuid_client).first()
        if(my_uuid):
            return {"client.uuid": uuid_client}
        else:
            raise HTTPException(status_code=404, detail="UUID não encontrado")

def identificar_cliente_do_pedido(pedido: ListaPedido, request: Request):
    # Usa o mesmo corpo já validado, sem mudar o JSON enviado pelo frontend.
    request.state.uuid_cliente = pedido.uuid_client


@router.post("/pedido", dependencies=[Depends(identificar_cliente_do_pedido)])
@limiter.limit("120/minute")  # Limite total para quem compartilha o IP.
@limiter.limit("20/minute", key_func=chave_cliente)  # Limite individual do cliente.
def criar_pedido(pedido: ListaPedido, request: Request):
    with Session() as session:
        travar(session)
        cliente = session.query(Client).filter_by(uuid=pedido.uuid_client).first()
        if not cliente:
            raise HTTPException(status_code=404, detail="UUID não encontrado")

        total = Decimal("0")
        cardapio_por_id = {}
        for item in pedido.itens:
            item_existe = session.get(Cardapio, item.item_id)
            if not item_existe or item_existe.excluido:
                raise HTTPException(status_code=404, detail="O item não existe")
            elif not item_existe.disponivel:
                raise HTTPException(status_code=422, detail=f"O item {item_existe.nome} não está disponivel")
            cardapio_por_id[item.item_id] = item_existe
            total += item_existe.preco * item.quantidade

        demanda = {}
        for linha in pedido.itens:
            demanda[linha.item_id] = demanda.get(linha.item_id, 0) + linha.quantidade
        necessidades(session, demanda)

        novo_pedido = Pedido(
            client_id=cliente.id,
            status="criado",
            status_pagamento="aguardando_pagamento",
            created_at=datetime.now(timezone.utc),
            total=total,
        )
        session.add(novo_pedido)
        session.flush()

        for item in pedido.itens:
            produto = cardapio_por_id[item.item_id]
            session.add(ItemPedido(
                pedido_id=novo_pedido.id,
                item_cardapio=item.item_id,
                quantidade=item.quantidade,
                preco_unitario=produto.preco,
            ))

        session.commit()
        return {"pedido_id": novo_pedido.id, "total": str(total)}
        
@router.get("/cardapio")
def consultarCardapio():
    with Session() as session:
        travar(session)
        produtos, receitas = catalogo(session)
        itens = (
            session.query(Cardapio)
            .filter_by(disponivel=True, excluido=False)
            .all()
        )

        return [
            {
                "id": item.id,
                "nome": item.nome,
                "tipo": item.tipo,
                "preco": item.preco,
                "preco_formatado": (
                    f"R$ {item.preco:.2f}".replace(".", ",")
                ),
                "imagem_url": item.imagem_url,
                **sinal_publico(item, produtos, receitas),
            }
            for item in itens
        ]
    
def prioridade_pedido(p):
    if p.status == "retirado":
        return 4
    if p.status_pagamento == "pago":
        return 1
    if p.status_pagamento == "aguardando_pagamento":
        return 2
    return 3
    
@router.get("/clientes/{uuid_client}/pedidos")
def existe_pedidos(uuid_client: str):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=uuid_client).first()
        if not cliente:
            raise HTTPException (status_code=404, detail="O UUID não existe no BD")
        
        pedidos = session.query(Pedido).filter_by(client_id=cliente.id).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).order_by(Pedido.created_at).all()
        
        pedidos = sorted(pedidos, key=prioridade_pedido)

        resultados = []
        for p in pedidos:
            itens = []
            for i in p.itens:
                itens.append({"nome": i.produto.nome, "quantidade": i.quantidade, "preco_unitario": i.preco_unitario})
            codigo = p.codigo_retirada if (p.status != "retirado" and p.status_pagamento == "pago") else None
            resultados.append({"id": p.id, "status": p.status, "status_pagamento": p.status_pagamento, "total": p.total, "itens": itens, "codigo_retirada": codigo})
        return resultados

class PagarPix(BaseModel):
    uuid_client: str

@router.post("/pedido/{pedido_id}/pix")
@limiter.limit("20/minute")
def gerar_pix(pedido_id: int, corpo: PagarPix, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=corpo.uuid_client).first()
        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id).with_for_update().first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Pedido não encontrado")

        if pedido.status_pagamento == "pago":
            raise HTTPException(status_code=409, detail="O pedido já foi pago.")
        if pedido.total is None:
            raise HTTPException(status_code=422, detail="O pedido não tem valor total.")

        impedir_fluxo_legado(session, pedido.id)
        chave_antiga = f"pedido-{pedido.id}"
        if not pedido.id_pagamento_externo and not pedido.chave_idempotencia_pix:
            # Pedidos anteriores à migração mantêm a chave usada originalmente.
            pedido.chave_idempotencia_pix = chave_antiga
            session.commit()
            session.refresh(pedido, with_for_update=True)

        for tentativa in range(2):
            if pedido.status_pagamento == "pago":
                raise HTTPException(status_code=409, detail="O pedido já foi pago.")
            if pedido.id_pagamento_externo:
                dados = consultar_order(pedido.id_pagamento_externo)
                break
            try:
                dados = criar_order_pix(pedido.id, pedido.total, pedido.chave_idempotencia_pix)
            except ChavePixInconsistente:
                # Troca a chave antiga somente quando o MP pede explicitamente.
                if tentativa != 0 or pedido.chave_idempotencia_pix != chave_antiga:
                    print("Erro Mercado Pago: 409 order_inconsistent_state")
                    raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
                pedido.chave_idempotencia_pix = str(uuid.uuid4())
                # Salva ANTES da chamada externa, inclusive se ela der timeout.
                session.commit()
                session.refresh(pedido, with_for_update=True)
                continue
            pedido.id_pagamento_externo = dados["id"]
            break
        session.commit()

    pagamento = dados["transactions"]["payments"][0]
    metodo = pagamento.get("payment_method", {})
    
    if "qr_code" not in metodo:
        return {"qr_code": None, "status_order": dados.get("status")}
    return {
        "qr_code": metodo["qr_code"],
        "qr_code_base64": metodo.get("qr_code_base64"),
        "ticket_url": metodo.get("ticket_url"),
        "status_order": dados.get("status"),
    }
    
@router.post("/pedido/{pedido_id}/confirmar-pagamento")
@limiter.limit("40/minute")
def confirmar_pagamento_pix(pedido_id: int, corpo: PagarPix, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=corpo.uuid_client).first()
        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id).first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Pedido não encontrado")

        if pedido.status_pagamento == "pago":
            return {"status_pagamento": "pago"}
        if pedido.id_pagamento_externo is None:
            raise HTTPException(status_code=409, detail="Gere o Pix primeiro.")

        id_pedido = pedido.id
        total = pedido.total
        id_order = pedido.id_pagamento_externo

    dados = consultar_order(id_order)
    print("status MP:", dados.get("status"), dados.get("status_detail"))  # temporário

    pago = (
        dados.get("status") == "processed"
        and dados.get("status_detail") == "accredited"
        and Decimal(dados["total_amount"]) == total
        and dados.get("external_reference") == str(id_pedido)
    )
    if not pago:
        return {"status_pagamento": "aguardando_pagamento"}

    with Session() as session:
        pedido = session.query(Pedido).filter_by(id=id_pedido).with_for_update().first()
        if pedido.status_pagamento != "pago":
            pedido.status_pagamento = "pago"
            pedido.pago_em = datetime.now(timezone.utc)
            pedido.codigo_retirada = str(uuid.uuid4())
            session.commit()

    return {"status_pagamento": "pago"}

class PagarCheckout(BaseModel):
    uuid_client: str


@router.post("/pedido/{pedido_id}/checkout")
@limiter.limit("20/minute")
def gerar_checkout(
    pedido_id: int,
    corpo: PagarCheckout,
    request: Request,
):
    with Session() as session:
        cliente = session.query(Client).filter_by(
            uuid=corpo.uuid_client
        ).first()

        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(
                id=pedido_id,
                client_id=cliente.id,
            ).with_for_update().first()

        if not pedido:
            raise HTTPException(
                status_code=404,
                detail="Pedido não encontrado",
            )

        if pedido.status_pagamento == "pago":
            raise HTTPException(
                status_code=409,
                detail="O pedido já foi pago.",
            )

        if pedido.total is None or pedido.total <= 0:
            raise HTTPException(
                status_code=422,
                detail="O pedido não tem valor válido.",
            )

        impedir_fluxo_legado(session, pedido.id)
        if pedido.id_pagamento_externo:
            dados = consultar_order(pedido.id_pagamento_externo)

            # Preserva o acesso ao Pix direto dos pedidos antigos.
            if dados.get("processing_mode") == "automatic":
                pagamentos = dados.get("transactions", {}).get("payments", [])

                metodo = next(
                    (
                        pagamento.get("payment_method", {})
                        for pagamento in pagamentos
                        if pagamento.get("payment_method", {}).get("id") == "pix"
                    ),
                    None,
                )

                if metodo is None:
                    raise HTTPException(
                        status_code=409,
                        detail="Este pagamento não pode ser aberto pelo checkout.",
                    )

                return {
                    "tipo_pagamento": "pix",
                    "qr_code": metodo.get("qr_code"),
                    "qr_code_base64": metodo.get("qr_code_base64"),
                    "status_order": dados.get("status"),
                }

            if dados.get("processing_mode") != "manual":
                raise HTTPException(
                    status_code=409,
                    detail="Tipo de pagamento não reconhecido.",
                )
        else:
            # Chave estável e diferente da usada para gerar Pix.
            chave = str(uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"supbar:checkout:{pedido.id}:{pedido.chave_idempotencia_pix}",
            ))

            dados = criar_order_checkout(
                pedido.id,
                pedido.total,
                chave,
            )

            pedido.id_pagamento_externo = dados["id"]
            session.commit()

        checkout_url = dados.get("checkout_url")
        if not checkout_url:
            raise HTTPException(
                status_code=502,
                detail="Link do checkout indisponível.",
            )

        return {"checkout_url": checkout_url}
