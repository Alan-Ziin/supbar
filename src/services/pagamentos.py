import uuid

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import HTTPException

from models.models import Pedido, TentativaPagamento
from src.database import Session
from src.pagamento_mp import consultar_order

def atualizar_pedido_por_webhook(order_id: str):
    with Session() as session:
        pedido = session.query(Pedido).filter_by(
            id_pagamento_externo=order_id
        ).first()

        if not pedido and not session.query(TentativaPagamento).filter(
            TentativaPagamento.estado.in_(["preparado", "incerto"])
        ).first():
            return
        pedido_id = pedido.id if pedido else None

    # Consulta o Mercado Pago, sem confiar no status enviado no webhook.
    dados = consultar_order(order_id)
    if dados.get("id") != order_id:
        raise HTTPException(502, "Identificador de pagamento divergente")
    from src.services.checkout import receber_order_transparente
    if receber_order_transparente(dados):
        return
    if pedido_id is None:
        return

    if (
        dados.get("id") != order_id
        or dados.get("external_reference") != str(pedido_id)
        or dados.get("status") != "processed"
        or dados.get("status_detail") != "accredited"
    ):
        return

    try:
        valor = Decimal(str(dados.get("total_amount")))
    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Valor inválido na resposta do Mercado Pago",
        )

    if not valor.is_finite():
        raise HTTPException(
            status_code=502,
            detail="Valor inválido na resposta do Mercado Pago",
        )

    with Session() as session:
        pedido = session.query(Pedido).filter_by(
            id=pedido_id,
            id_pagamento_externo=order_id,
        ).with_for_update().first()

        if not pedido:
            return

        if valor != pedido.total:
            raise HTTPException(
                status_code=502,
                detail="Valor do pagamento diferente do pedido",
            )

        if pedido.status_pagamento == "pago":
            print("Webhook: pedido já estava pago", pedido.id)
            return

        pedido.status_pagamento = "pago"
        pedido.pago_em = datetime.now(timezone.utc)
        pedido.codigo_retirada = str(uuid.uuid4())
        session.commit()

        print("Webhook: pedido marcado como pago", pedido.id)