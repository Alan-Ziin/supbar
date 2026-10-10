import hashlib
import hmac

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from src.config import MP_WEBHOOK_SECRET
from src.services.pagamentos import atualizar_pedido_por_webhook

router = APIRouter()

@router.post("/webhooks/mercadopago")
async def receber_webhook(request: Request):
    if not MP_WEBHOOK_SECRET:
        raise HTTPException(
            status_code=503,
            detail="Webhook não configurado",
        )

    assinatura = request.headers.get("x-signature", "")
    requisicao_id = request.headers.get("x-request-id")
    data_id = request.query_params.get("data.id")

    partes = {}
    for parte in assinatura.split(","):
        chave, separador, valor = parte.strip().partition("=")
        if separador:
            partes[chave] = valor.strip()

    ts = partes.get("ts")
    recebido = partes.get("v1")

    if not all((requisicao_id, data_id, ts, recebido)):
        print(
                "Webhook: campos presentes",
                {
                    "request_id": bool(requisicao_id),
                    "data_id": bool(data_id),
                    "ts": bool(ts),
                    "v1": bool(recebido),
                })
        raise HTTPException(
            status_code=401,
            detail="Assinatura ausente ou incompleta",
        )

    if (
        not ts.isascii()
        or not ts.isdigit()
        or len(recebido) != 64
        or any(c not in "0123456789abcdefABCDEF" for c in recebido)
    ):
        print("Webhook: formato de assinatura inválido")
        raise HTTPException(
            status_code=401,
            detail="Formato de assinatura inválido",
        )

    mensagem = (
        f"id:{data_id.lower()};"
        f"request-id:{requisicao_id};"
        f"ts:{ts};"
    )

    esperado = hmac.new(
        MP_WEBHOOK_SECRET.encode("utf-8"),
        mensagem.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(esperado, recebido.lower()):
        print("Webhook: assinatura não confere")
        raise HTTPException(
            status_code=401,
            detail="Assinatura inválida",
        )

    print("Webhook Mercado Pago: assinatura validada")

    await run_in_threadpool(atualizar_pedido_por_webhook, data_id)

    return {"received": True}