"""Validação HMAC das notificações do Mercado Pago."""
import hashlib
import hmac
import logging
import re

from fastapi import HTTPException

ORDER_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
logger = logging.getLogger(__name__)


def validar_assinatura(assinatura, requisicao_id, order_id, segredo, *, referencia=None):
    if not segredo:
        logger.warning("Webhook rejeitado: MP_WEBHOOK_SECRET ausente")
        raise HTTPException(status_code=503, detail="Webhook não configurado")
    if (not assinatura or not requisicao_id or not order_id
            or not ORDER_ID.fullmatch(order_id)):
        logger.warning("Webhook rejeitado: assinatura_presente=%s request_id_presente=%s id_valido=%s",
                       bool(assinatura), bool(requisicao_id), bool(order_id and ORDER_ID.fullmatch(order_id)))
        raise HTTPException(status_code=401, detail="Notificação inválida")

    campos = {}
    for parte in assinatura.split(","):
        nome, separador, valor = parte.strip().partition("=")
        if separador:
            campos.setdefault(nome.strip().lower(), []).append(valor.strip())
    timestamps = campos.get("ts", [])
    if len(timestamps) != 1 or not timestamps[0].isdigit():
        logger.warning("Webhook rejeitado: campo ts ausente, duplicado ou inválido")
        raise HTTPException(status_code=401, detail="Notificação inválida")

    # O SDK oficial preserva data.id no manifesto (inclusive IDs ORD em maiúsculas).
    manifesto = f"id:{order_id};request-id:{requisicao_id.strip()};ts:{timestamps[0]};"
    calculada = hmac.new(segredo.encode(), manifesto.encode(), hashlib.sha256).hexdigest()
    if not any(re.fullmatch(r"[0-9a-f]{64}", valor) and hmac.compare_digest(calculada, valor)
               for valor in campos.get("v1", [])):
        # Diagnóstico de normalização: nunca registra segredo, assinatura ou manifesto.
        minusculas = f"id:{order_id.lower()};request-id:{requisicao_id.strip()};ts:{timestamps[0]};"
        calculada_minusculas = hmac.new(segredo.encode(), minusculas.encode(), hashlib.sha256).hexdigest()
        validas = [valor for valor in campos.get("v1", []) if re.fullmatch(r"[0-9a-f]{64}", valor)]
        # Metadados para investigar normalização e headers alterados por proxies.
        # As variantes abaixo são somente diagnóstico: não autorizam a notificação.
        sem_request_id = f"id:{order_id};ts:{timestamps[0]};"
        calculada_sem_request_id = hmac.new(segredo.encode(), sem_request_id.encode(), hashlib.sha256).hexdigest()
        logger.warning("Webhook rejeitado: HMAC divergente; v1_formato_valido=%s id_minusculas_confere=%s",
                       bool(validas), any(hmac.compare_digest(calculada_minusculas, valor) for valor in validas))
        logger.warning("Webhook diagnóstico: x-request-id=%r segredo_com_espacos=%s sem_request_id_confere=%s",
                       requisicao_id[:128], segredo != segredo.strip(),
                       any(hmac.compare_digest(calculada_sem_request_id, valor) for valor in validas))
        sem_id = f"request-id:{requisicao_id.strip()};ts:{timestamps[0]};"
        hash_sem_id = hmac.new(segredo.encode(), sem_id.encode(), hashlib.sha256).hexdigest()
        referencia_confere = False
        if isinstance(referencia, str) and re.fullmatch(r"[0-9]{1,10}", referencia):
            com_referencia = f"id:{referencia};request-id:{requisicao_id.strip()};ts:{timestamps[0]};"
            hash_referencia = hmac.new(segredo.encode(), com_referencia.encode(), hashlib.sha256).hexdigest()
            referencia_confere = any(hmac.compare_digest(hash_referencia, valor) for valor in validas)
        logger.warning("Webhook formato: referencia_confere=%s sem_id_confere=%s",
                       referencia_confere, any(hmac.compare_digest(hash_sem_id, valor) for valor in validas))
        raise HTTPException(status_code=401, detail="Assinatura inválida")
