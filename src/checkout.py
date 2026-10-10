"""Checkout Pro pela Orders API: criação e validação do checkout hospedado."""
from decimal import Decimal
from urllib.parse import urlencode, urlsplit

import requests
from fastapi import HTTPException

from src.webhook import ORDER_ID

CHECKOUT_HOSTS = {
    "mercadopago.com.br", "www.mercadopago.com.br", "sandbox.mercadopago.com.br",
    "mercadopago.com", "www.mercadopago.com", "sandbox.mercadopago.com",
}


def url_publica(valor):
    try:
        url = urlsplit(valor)
        valida = (url.scheme == "https" and url.hostname and not url.username
                  and not url.password and not url.query and not url.fragment
                  and url.port in (None, 443))
    except (ValueError, TypeError, AttributeError):
        valida = False
    if not valida:
        raise HTTPException(status_code=503, detail="Checkout não configurado. Contate o bar.")
    return valor.rstrip("/")


def criar_checkout(pedido_id, total, referencia, frontend_url, token):
    if not token:
        raise HTTPException(status_code=503, detail="Pagamento não configurado.")
    retorno = url_publica(frontend_url) + "/?" + urlencode({"checkout": "retorno", "pedido": pedido_id}) + "#meus-pedidos"
    valor = f"{total:.2f}"
    corpo = {
        "type": "online", "processing_mode": "manual", "capture_mode": "automatic",
        "total_amount": valor, "currency": "BRL", "external_reference": referencia,
        "description": f"Pedido #{pedido_id} - Supbar", "expiration_time": "PT30M",
        "items": [{"title": f"Pedido #{pedido_id} - Supbar", "unit_price": valor, "quantity": 1}],
        "config": {
            "online": {"success_url": retorno, "failure_url": retorno, "pending_url": retorno,
                       "auto_return": "approved"},
            "payment_method": {"not_allowed_types": ["ticket"], "max_installments": 1},
        },
    }
    try:
        resposta = requests.post("https://api.mercadopago.com/v1/orders", json=corpo,
            headers={"Authorization": f"Bearer {token}", "X-Idempotency-Key": f"checkout-{referencia}"},
            timeout=15)
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Não foi possível abrir o pagamento agora.")
    if resposta.status_code not in (200, 201):
        print("Erro Mercado Pago Checkout Pro:", resposta.status_code)
        raise HTTPException(status_code=502, detail="Não foi possível abrir o pagamento agora.")
    try:
        dados = resposta.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    if not isinstance(dados, dict):
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    return dados


def ler_checkout(dados, pedido):
    order_id = dados.get("id")
    try:
        valido = (
            isinstance(order_id, str) and ORDER_ID.fullmatch(order_id) and len(order_id) <= 50
            and dados.get("external_reference") == pedido.referencia_checkout
            and Decimal(str(dados["total_amount"])) == pedido.total
            and dados.get("currency") == "BRL" and dados.get("processing_mode") == "manual"
        )
    except (KeyError, TypeError, ValueError, ArithmeticError):
        valido = False
    if not valido:
        raise HTTPException(status_code=502, detail="Checkout de pagamento inválido.")
    checkout_url = dados.get("checkout_url")
    try:
        url = urlsplit(checkout_url) if isinstance(checkout_url, str) else None
        valida = (url and url.scheme == "https" and url.hostname in CHECKOUT_HOSTS
                  and not url.username and not url.password and url.port in (None, 443))
    except ValueError:
        valida = False
    if not valida:
        raise HTTPException(status_code=502, detail="Página de pagamento inválida.")
    return order_id, checkout_url


def checkout_pago(pedido, dados):
    """Exige recebimento integral; chamado somente para a API autenticada."""
    try:
        return (
            dados.get("status_detail") == "accredited"
            and dados.get("currency") == "BRL"
            and Decimal(str(dados["total_paid_amount"])) == pedido.total
        )
    except (KeyError, TypeError, ValueError, ArithmeticError):
        return False
