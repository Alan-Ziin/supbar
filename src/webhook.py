"""Validação da assinatura das notificações do Mercado Pago."""
import hashlib
import hmac
import logging
import re

from fastapi import HTTPException

ORDER_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")
logger = logging.getLogger(__name__)


def validar_assinatura(assinatura, request_id, order_id, segredo):
    if not segredo:
        logger.warning("Webhook rejeitado: motivo=segredo_ausente")
        raise HTTPException(status_code=503, detail="Webhook não configurado")
    if (not assinatura or len(assinatura) > 2048 or not request_id
            or not request_id.strip() or len(request_id) > 256
            or not order_id or not ORDER_ID.fullmatch(order_id)):
        logger.warning("Webhook rejeitado: motivo=headers_ou_id_invalidos")
        raise HTTPException(status_code=401, detail="Notificação inválida")

    campos = {}
    for parte in assinatura.split(","):
        nome, separador, valor = parte.partition("=")
        if separador:
            campos.setdefault(nome.strip().lower(), []).append(valor.strip())
    timestamps = campos.get("ts", [])
    assinaturas = campos.get("v1", [])
    if len(timestamps) != 1 or not re.fullmatch(r"[0-9]{1,20}", timestamps[0]):
        logger.warning("Webhook rejeitado: motivo=timestamp_invalido")
        raise HTTPException(status_code=401, detail="Notificação inválida")
    validas = [valor for valor in assinaturas if re.fullmatch(r"[0-9a-f]{64}", valor)]
    if not validas:
        logger.warning("Webhook rejeitado: motivo=assinatura_malformada")
        raise HTTPException(status_code=401, detail="Notificação inválida")

    # Mesmo manifesto do SDK oficial: preserva as maiúsculas/minúsculas de data.id.
    manifesto = f"id:{order_id};request-id:{request_id.strip()};ts:{timestamps[0]};"
    calculada = hmac.new(segredo.encode(), manifesto.encode(), hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(calculada, valor) for valor in validas):
        # Apenas um identificador público para correlacionar a entrega no painel.
        logger.warning("Webhook rejeitado: motivo=HMAC_divergente request_id=%r", request_id[:128])
        raise HTTPException(status_code=401, detail="Assinatura inválida")
