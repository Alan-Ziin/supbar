from decimal import Decimal

import requests
from fastapi import HTTPException

from src.config import (
    FRONTEND_URL,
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
    try:
        resposta = requests.get(
            f"https://api.mercadopago.com/v1/orders/{order_id}",
            headers={"Authorization": f"Bearer {MP_ACCESS_TOKEN}"},
            timeout=15,
        )
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    if resposta.status_code != 200:
        print("Erro Mercado Pago:", resposta.status_code)  # só o status, o corpo fica de fora
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    return resposta.json()

def criar_order_checkout(
    pedido_id: int,
    total: Decimal,
    chave_idempotencia: str,
) -> dict:
    valor = f"{total:.2f}"
    url_retorno = FRONTEND_URL.rstrip("/") + "/"
    
    corpo = {
        "type": "online",
        "processing_mode": "manual",
        "total_amount": valor,
        "external_reference": str(pedido_id),
        "description": f"Pedido SUPBAR #{pedido_id}",
        "items": [{
            "title": f"Pedido SUPBAR #{pedido_id}",
            "quantity": 1,
            "unit_price": valor,
        }],
        "config": {
            "payment_method": {
                "not_allowed_types": ["ticket"],
            },
            "online": {
                "success_url": url_retorno,
                "failure_url": url_retorno,
                "pending_url": url_retorno,
                "auto_return": "approved",
            },
        },
    }
    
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
        raise HTTPException(
            status_code=502,
            detail="Não foi possível criar o checkout agora.",
        )

    if resposta.status_code not in (200, 201):
        print("Erro checkout Mercado Pago:", resposta.status_code)
        try:
            erro = resposta.json()
        except ValueError:
            erro = {}

        if isinstance(erro, dict):
            erros = erro.get("errors", [])
            if isinstance(erros, list):
                for item in erros:
                    if isinstance(item, dict):
                        print("Checkout MP — detalhe:", item.get("code"))
                        print("Checkout MP — descrição:", item.get("message"))
                        print("Checkout MP — campo:", item.get("path"))
                        print("Checkout MP — detalhes:", item.get("details"))
                        print("Checkout MP — código:", erro.get("error"))
        raise HTTPException(
            status_code=502,
            detail="Não foi possível criar o checkout agora.",
        )

    try:
        dados = resposta.json()
    except ValueError:
        raise HTTPException(
            status_code=502,
            detail="Resposta inválida do Mercado Pago.",
        )

    if (
        not isinstance(dados, dict)
        or not dados.get("id")
        or not dados.get("checkout_url")
    ):
        raise HTTPException(
            status_code=502,
            detail="Mercado Pago não retornou o link do checkout.",
        )

    return dados