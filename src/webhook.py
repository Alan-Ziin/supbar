"""Validação HMAC das notificações do Mercado Pago."""
import hashlib
import hmac
import re

from fastapi import HTTPException

ORDER_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")


def validar_assinatura(assinatura, requisicao_id, order_id, segredo):
    if not segredo:
        raise HTTPException(status_code=503, detail="Webhook não configurado")
    if (not assinatura or not requisicao_id or not order_id
            or not ORDER_ID.fullmatch(order_id)):
        raise HTTPException(status_code=401, detail="Notificação inválida")

    campos = {}
    for parte in assinatura.split(","):
        nome, separador, valor = parte.strip().partition("=")
        if separador:
            campos.setdefault(nome, []).append(valor)
    timestamps = campos.get("ts", [])
    if len(timestamps) != 1 or not timestamps[0].isdigit():
        raise HTTPException(status_code=401, detail="Notificação inválida")

    # data.id vem da query da URL; IDs alfanuméricos usam minúsculas no manifesto.
    manifesto = f"id:{order_id.lower()};request-id:{requisicao_id};ts:{timestamps[0]};"
    calculada = hmac.new(segredo.encode(), manifesto.encode(), hashlib.sha256).hexdigest()
    if not any(re.fullmatch(r"[0-9a-f]{64}", valor) and hmac.compare_digest(calculada, valor)
               for valor in campos.get("v1", [])):
        raise HTTPException(status_code=401, detail="Assinatura inválida")
