from fastapi import APIRouter, Request, Response

from src.limites import limiter
from src.schemas.pagamento import EstadoPagamento, NovoPagamento
from src.services.checkout import configuracao_publica, consultar_pagamento, criar_pagamento

router = APIRouter()


@router.get("/pagamentos/config")
def configuracao(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return configuracao_publica()


@router.post("/pedido/{pedido_id}/pagamento")
@limiter.limit("10/minute")
def pagar(pedido_id: int, corpo: NovoPagamento, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return criar_pagamento(pedido_id, corpo)


@router.post("/pedido/{pedido_id}/pagamento/status")
@limiter.limit("30/minute")
def consultar(pedido_id: int, corpo: EstadoPagamento, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return consultar_pagamento(pedido_id, corpo.uuid_client, corpo.atualizar)
