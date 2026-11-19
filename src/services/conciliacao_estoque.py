import asyncio
import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import requests
from fastapi import HTTPException
from sqlalchemy import case
from starlette.concurrency import run_in_threadpool

from models.models import Pedido, TentativaPagamento
from src import config
from src.database import Session
from src.pagamento_mp import consultar_order
from src.services.checkout import TERMINAIS, _validar_order, aplicar_order, referencia, em_utc

logger = logging.getLogger(__name__)


def conciliar_tentativa(tentativa_id, order_id):
    dados = consultar_order(order_id)
    if not isinstance(dados, dict) or dados.get("id") != order_id:
        raise HTTPException(502, "Resposta divergente do Mercado Pago.")
    cancelar = False
    with Session() as session:
        tentativa = session.get(TentativaPagamento, tentativa_id)
        if not tentativa:
            raise HTTPException(404, "Tentativa não encontrada.")
        pedido = session.get(Pedido, tentativa.pedido_id)
        _validar_order(dados, pedido, tentativa)
        cancelar = (tentativa.metodo == "pix" and tentativa.pix_limite_em is not None
                    and em_utc(tentativa.pix_limite_em) <= datetime.now(timezone.utc)
                    and dados.get("status") in {"created", "action_required"})
    if cancelar:
        try:
            requests.post(f"https://api.mercadopago.com/v1/orders/{order_id}/cancel",
                headers={"Authorization": f"Bearer {config.MP_ACCESS_TOKEN}",
                    "X-Idempotency-Key": str(uuid.uuid5(uuid.NAMESPACE_URL, f"supbar:expirar-pix:{tentativa_id}"))}, timeout=15)
        except requests.RequestException:
            pass  # A resposta pode ter se perdido; somente o GET libera estoque.
        dados = consultar_order(order_id)
    with Session() as session:
        tentativa = session.get(TentativaPagamento, tentativa_id)
        if not tentativa:
            raise HTTPException(404, "Tentativa não encontrada.")
        pedido = session.query(Pedido).filter_by(id=tentativa.pedido_id).with_for_update().first()
        session.refresh(tentativa)
        if dados.get("external_reference") != referencia(tentativa):
            raise HTTPException(409, "Esta cobrança não pertence à tentativa informada.")
        aplicar_order(session, pedido, tentativa, dados)
        tentativa.estoque_revisado_em = datetime.now(timezone.utc)
        session.commit()
        return {"pedido_id": pedido.id, "estado": tentativa.estado}


def conciliar_pendentes(limite=20):
    with Session() as session:
        tentativas = session.query(TentativaPagamento).filter(
            TentativaPagamento.estado.in_(["preparado", "pendente", "incerto"]),
            TentativaPagamento.order_id.isnot(None),
            (TentativaPagamento.estoque_revisado_em.is_(None)
             | (TentativaPagamento.estoque_revisado_em < datetime.now(timezone.utc) - timedelta(seconds=45))
             | ((TentativaPagamento.pix_limite_em <= datetime.now(timezone.utc))
                & (TentativaPagamento.estoque_revisado_em < datetime.now(timezone.utc) - timedelta(seconds=8)))),
        ).order_by(case((TentativaPagamento.pix_limite_em <= datetime.now(timezone.utc), 0), else_=1),
                   TentativaPagamento.estoque_revisado_em.asc().nullsfirst(), TentativaPagamento.criado_em).with_for_update(skip_locked=True).limit(limite).all()
        candidatos = [(t.id, t.order_id) for t in tentativas]
        for tentativa in tentativas:
            tentativa.estoque_revisado_em = datetime.now(timezone.utc)
        session.commit()
    def conferir(candidato):
        try:
            conciliar_tentativa(*candidato)
        except Exception:
            logger.warning("Conciliação pendente da tentativa %s; reserva preservada.", candidato[0])
    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(conferir, candidatos))
    # Cobranças legadas com ID conhecido também precisam sair do estado pendente
    # antes da ativação inicial do estoque. Não são criadas novas cobranças.
    with Session() as session:
        legados = session.query(Pedido).filter(
            Pedido.status_pagamento == "aguardando_pagamento", Pedido.id_pagamento_externo.isnot(None),
            ~session.query(TentativaPagamento.id).filter(TentativaPagamento.pedido_id == Pedido.id).exists(),
        ).order_by(Pedido.id).limit(limite).all()
        ids = [(p.id, p.id_pagamento_externo) for p in legados]
    for pedido_id, order_id in ids:
        try:
            dados = consultar_order(order_id)
            with Session() as session:
                pedido = session.query(Pedido).filter_by(id=pedido_id).with_for_update().first()
                if (pedido.status_pagamento != "aguardando_pagamento" or dados.get("id") != order_id
                        or dados.get("external_reference") != str(pedido_id)
                        or Decimal(str(dados.get("total_amount"))) != pedido.total):
                    continue
                if dados.get("status") in TERMINAIS:
                    pedido.status_pagamento = "cancelado"
                    session.commit()
                elif dados.get("status") == "processed" and dados.get("status_detail") == "accredited":
                    pedido.status_pagamento = "pago"
                    pedido.pago_em = datetime.now(timezone.utc)
                    pedido.codigo_retirada = pedido.codigo_retirada or str(uuid.uuid4())
                    session.commit()
        except Exception:
            logger.warning("Pagamento antigo do pedido %s requer conciliação; estado preservado.", pedido_id)


async def executar_periodicamente():
    while True:
        await asyncio.sleep(10)
        try:
            await run_in_threadpool(conciliar_pendentes)
        except Exception:
            logger.warning("Conciliação temporariamente indisponível; nova tentativa em outro ciclo.")
