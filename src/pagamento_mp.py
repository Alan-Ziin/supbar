from decimal import Decimal

import requests
from fastapi import HTTPException

from src.config import (
    MP_ACCESS_TOKEN,
    MP_EMAIL_PAGADOR,
    MP_MODO_TESTE,
)

class ChavePixInconsistente(Exception):
    pass

def criar_order_pix(pedido_id: int, total: Decimal, chave_idempotencia: str) -> dict:
    valor = f"{total:.2f}"
    corpo = {
        "type": "online",
        "total_amount": valor,
        "external_reference": str(pedido_id),
        "processing_mode": "automatic",
        "transactions": {
            "payments": [{
                "amount": valor,
                "payment_method": {"id": "pix", "type": "bank_transfer"},
                "expiration_time": "PT30M",
            }]
        },
        "payer": {"email": MP_EMAIL_PAGADOR},
    }
    if MP_MODO_TESTE:
        corpo["payer"]["first_name"] = "APRO"

    try:
        resposta = requests.post(
            "https://api.mercadopago.com/v1/orders",
            json=corpo,
            headers={
                "Authorization": f"Bearer {MP_ACCESS_TOKEN}",
                "X-Idempotency-Key": chave_idempotencia,
            },
            timeout=15,
        )
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    if resposta.status_code not in (200, 201):
        if resposta.status_code == 409:
            try:
                erro = resposta.json()
            except ValueError:
                erro = {}
            erros = erro.get("errors", []) if isinstance(erro, dict) else []
            if isinstance(erros, list) and any(isinstance(item, dict) and
                    item.get("code") == "order_inconsistent_state" for item in erros):
                raise ChavePixInconsistente
        print("Erro Mercado Pago:", resposta.status_code)
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    return resposta.json()

def consultar_order(order_id: str) -> dict:
    resposta = requests.get(
        f"https://api.mercadopago.com/v1/orders/{order_id}",
        headers={"Authorization": f"Bearer {MP_ACCESS_TOKEN}"},
        timeout=15,
    )
    if resposta.status_code != 200:
        print("Erro Mercado Pago:", resposta.status_code)  # só o status, o corpo fica de fora
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    return resposta.json()