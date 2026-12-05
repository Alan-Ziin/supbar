"""Checkout Transparente via Orders: total do banco e tentativas idempotentes."""
import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from types import SimpleNamespace

import requests
from fastapi import HTTPException

from models.models import Client, Pedido, TentativaPagamento
from src import config
from src.database import Session
from src.pagamento_mp import consultar_order
from src.services.estoque import reservar, encerrar_reserva

TERMINAIS = {"failed", "canceled", "cancelled", "expired"}


def em_utc(instante):
    return instante.replace(tzinfo=timezone.utc) if instante.tzinfo is None else instante.astimezone(timezone.utc)


def configuracao_publica():
    from urllib.parse import urlparse
    dominio = urlparse(config.FRONTEND_URL).hostname
    apple = bool(config.MP_APPLE_PAY_ENABLED and config.MP_PUBLIC_KEY
                 and config.MP_APPLE_MERCHANT_ID and config.MP_APPLE_CERTIFICATE_HASH)
    return {
        "public_key": config.MP_PUBLIC_KEY or None,
        "device_id_enabled": True,
        "apple_pay": {
            "enabled": apple,
            "merchant_id": config.MP_APPLE_MERCHANT_ID if apple else None,
            "certificate_hash": config.MP_APPLE_CERTIFICATE_HASH if apple else None,
            "domain": dominio if apple else None,
        },
        "google_pay": {"enabled": False},
    }


def buscar_pedido(session, pedido_id, cliente_uuid):
    cliente = session.query(Client).filter_by(uuid=str(cliente_uuid)).first()
    pedido = (session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id)
              .with_for_update().first()) if cliente else None
    if not pedido:
        raise HTTPException(404, "Pedido não encontrado")
    return pedido


def impedir_fluxo_legado(session, pedido_id):
    if session.query(TentativaPagamento).filter_by(pedido_id=pedido_id).first():
        raise HTTPException(409, "Continue o pagamento na tela de checkout do SUPBAR.")
    if not session.get(Pedido, pedido_id).id_pagamento_externo:
        raise HTTPException(409, "Inicie o pagamento pelo checkout atual do SUPBAR.")


def referencia(tentativa):
    return f"supbar-{tentativa.pedido_id}-{tentativa.id}"


def _validar_order(dados, pedido, tentativa):
    try:
        total = Decimal(str(dados.get("total_amount")))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(502, "Resposta inválida do pagamento.")
    if (not dados.get("id") or not total.is_finite() or total != pedido.total
            or dados.get("external_reference") != referencia(tentativa)
            or (tentativa.order_id and tentativa.order_id != dados["id"])):
        raise HTTPException(502, "Não foi possível conferir o pagamento.")


def aplicar_order(session, pedido, tentativa, dados):
    _validar_order(dados, pedido, tentativa)
    tentativa.order_id = dados["id"]
    status = dados.get("status")
    # A confirmação nunca é baseada em parâmetros do navegador.
    if status == "processed" and dados.get("status_detail") == "accredited":
        encerrar_reserva(session, tentativa, pago=True)
        tentativa.estado = "pago"
        if pedido.status_pagamento != "pago":
            pedido.status_pagamento = "pago"
            pedido.pago_em = datetime.now(timezone.utc)
            pedido.codigo_retirada = str(uuid.uuid4())
    elif tentativa.estado != "pago":
        if status in TERMINAIS:
            encerrar_reserva(session, tentativa, pago=False)
            tentativa.estado = "recusado"
        elif tentativa.estado != "recusado":
            # Uma consulta antiga, recebida depois de um cancelamento,
            # não pode reabrir a tentativa cuja reserva já foi liberada.
            tentativa.estado = "pendente"
    pagamentos = dados.get("transactions", {}).get("payments", [])
    if tentativa.metodo == "pix":
        codigo = next((p.get("payment_method", {}).get("qr_code") for p in pagamentos
                       if p.get("payment_method", {}).get("id") == "pix"), None)
        if isinstance(codigo, str) and len(codigo) <= 10000:
            tentativa.qr_code = codigo
            if tentativa.pix_limite_em is None and tentativa.estoque_estado is not None:
                try:
                    inicio = datetime.fromisoformat(str(dados.get("created_date")).replace("Z", "+00:00"))
                    if inicio.tzinfo is None:
                        raise ValueError
                except ValueError:
                    inicio = datetime.now(timezone.utc)
                tentativa.pix_limite_em = inicio + timedelta(minutes=6)
    ultima = (session.query(TentativaPagamento).filter_by(pedido_id=pedido.id)
              .order_by(TentativaPagamento.criado_em.desc()).first())
    if not ultima or ultima.id == tentativa.id or tentativa.estado == "pago":
        pedido.id_pagamento_externo = dados["id"]
    tentativa.atualizado_em = datetime.now(timezone.utc)


def resposta_publica(pedido, tentativa=None):
    status = "pago" if pedido.status_pagamento == "pago" else (
        tentativa.estado if tentativa else "novo")
    resposta = {"pedido_id": pedido.id, "total": f"{pedido.total:.2f}",
                "status": status, "tentativa_id": tentativa.id if tentativa else None,
                "metodo": tentativa.metodo if tentativa else None}
    resposta["itens"] = [{"nome": linha.produto.nome, "quantidade": linha.quantidade,
                          "preco_unitario": str(linha.preco_unitario)} for linha in pedido.itens]
    if tentativa and tentativa.metodo == "pix":
        resposta["qr_code"] = tentativa.qr_code
        resposta["pix_limite_em"] = em_utc(tentativa.pix_limite_em) if tentativa.pix_limite_em else None
        resposta["servidor_agora"] = datetime.now(timezone.utc)
        if tentativa.pix_limite_em and em_utc(tentativa.pix_limite_em) <= datetime.now(timezone.utc):
            resposta["qr_code"] = None
    # Nunca retornar payer, card token ou a resposta bruta do provedor.
    return resposta


def dados_integracao(pedido, corpo):
    # Preço e quantidade vêm do pedido salvo, nunca do navegador ou do preço atual do cardápio.
    dados = {
        "items": [{"title": linha.produto.nome, "external_code": str(linha.item_cardapio),
                   "quantity": linha.quantidade, "unit_price": f"{linha.preco_unitario:.2f}"}
                  for linha in sorted(pedido.itens, key=lambda linha: linha.id)],
        "statement_descriptor": "SUPBAR",
        "device_id": corpo.device_id,
    }
    if corpo.metodo == "pix":
        # Só tentativas novas recebem o campo: Pix antigos precisam repetir o corpo original.
        dados["descriptor_pix"] = True
    return dados


def _criar_no_mp(pedido, tentativa, corpo):
    valor = f"{pedido.total:.2f}"
    metodo = {"id": "pix", "type": "bank_transfer"} if corpo.metodo == "pix" else {
        "id": corpo.payment_method_id, "type": "credit_card", "token": corpo.token,
        "installments": 1,
    }
    pagamento = {"amount": valor, "payment_method": metodo}
    if corpo.metodo == "pix":
        pagamento["expiration_time"] = "PT30M"
    payer = corpo.payer.model_dump()
    if config.MP_MODO_TESTE and corpo.metodo == "pix":
        payer["first_name"] = "APRO"
    dados = {"type": "online", "processing_mode": "automatic",
             "total_amount": valor, "external_reference": referencia(tentativa),
             "payer": payer, "transactions": {"payments": [pagamento]}}
    headers = {"Authorization": f"Bearer {config.MP_ACCESS_TOKEN}",
               "X-Idempotency-Key": tentativa.id}
    # Não acrescentar campos às retomadas antigas: a mesma chave precisa repetir o mesmo pedido.
    integracao = tentativa.dados_integracao
    if integracao is not None:
        dados["items"] = integracao["items"]
        if corpo.metodo != "pix" or integracao.get("descriptor_pix") is True:
            metodo["statement_descriptor"] = integracao["statement_descriptor"]
        if integracao["device_id"]:
            headers["X-meli-session-id"] = integracao["device_id"]
    return requests.post(
        "https://api.mercadopago.com/v1/orders",
        json=dados, headers=headers, timeout=15,
    )


# Uma chamada ao MP expira em ~15 s. Sem conclusão registrada depois deste prazo, a chamada
# responsável é tratada como perdida (processo morto) e outra pode retomar com a mesma chave.
ENVIO_PRAZO = timedelta(seconds=45)


def _envio_em_andamento(tentativa, agora):
    iniciado = tentativa.envio_iniciado_em
    if iniciado is None or not tentativa.envio_responsavel:
        return False
    concluido = tentativa.envio_concluido_em
    if concluido is not None and em_utc(concluido) >= em_utc(iniciado):
        return False
    return em_utc(iniciado) + ENVIO_PRAZO > agora


def _marcar_incerto(tentativa):
    # Nunca rebaixa uma tentativa que já avançou (ex.: pendente confirmada por webhook).
    if tentativa.estado in {"preparado", "incerto"}:
        tentativa.estado = "incerto"
    tentativa.atualizado_em = datetime.now(timezone.utc)


def criar_pagamento(pedido_id, corpo):
    if not config.MP_ACCESS_TOKEN:
        raise HTTPException(503, "Pagamento indisponível no momento.")
    if corpo.metodo != "pix" and not config.MP_PUBLIC_KEY:
        raise HTTPException(503, "Pagamento com cartão indisponível no momento.")
    if corpo.metodo == "apple_pay" and not configuracao_publica()["apple_pay"]["enabled"]:
        raise HTTPException(409, "Apple Pay ainda não foi habilitado.")
    fingerprint = hashlib.sha256(json.dumps(
        # Device ID é metadado: mudar de sessão não invalida uma tentativa já existente.
        corpo.model_dump(mode="json", exclude={"uuid_client", "tentativa_id", "device_id"}),
        sort_keys=True, separators=(",", ":"),
    ).encode()).hexdigest()
    tentativa_id = str(corpo.tentativa_id)
    # Persiste a chave ANTES da chamada externa. A trava do pedido serializa cliques.
    with Session() as session:
        pedido = buscar_pedido(session, pedido_id, corpo.uuid_client)
        if pedido.status_pagamento == "pago":
            return resposta_publica(pedido)
        tentativa = session.get(TentativaPagamento, tentativa_id)
        ultima = (session.query(TentativaPagamento).filter_by(pedido_id=pedido.id)
                  .order_by(TentativaPagamento.criado_em.desc()).first())
        if tentativa and (tentativa.pedido_id != pedido.id or tentativa.fingerprint != fingerprint):
            raise HTTPException(409, "Esta tentativa já foi usada com outros dados.")
        ativa = (session.query(TentativaPagamento).filter(
            TentativaPagamento.pedido_id == pedido.id,
            TentativaPagamento.estado != "recusado",
            TentativaPagamento.id != tentativa_id,
        ).first())
        if ativa:
            raise HTTPException(409, "Já existe um pagamento em andamento. Consulte seu estado.")
        if not tentativa:
            if pedido.id_pagamento_externo and not ultima:
                raise HTTPException(409, "Este pedido já tem um pagamento. Continue pelo pagamento anterior.")
            if pedido.total is None or pedido.total <= 0:
                raise HTTPException(422, "Valor do pedido inválido.")
            tentativa = TentativaPagamento(id=tentativa_id, pedido_id=pedido.id,
                                          metodo=corpo.metodo, fingerprint=fingerprint,
                                          estado="preparado",
                                          dados_integracao=dados_integracao(pedido, corpo),
                                          pagador_email=corpo.payer.email,
                                          pagador_documento_tipo=corpo.payer.identification.type,
                                          pagador_documento=corpo.payer.identification.number)
            session.add(tentativa)
            reservar(session, pedido, tentativa)
            session.commit()
        elif tentativa.estado in {"pago", "recusado", "pendente"}:
            return resposta_publica(pedido, tentativa)

    # Fase 2a: assumir o envio. O registro é confirmado no banco ANTES do POST, assim
    # um processo que morre durante a chamada deixa rastro de que o MP pode ter recebido.
    chamada_id = str(uuid.uuid4())
    with Session() as session:
        pedido = buscar_pedido(session, pedido_id, corpo.uuid_client)
        tentativa = session.get(TentativaPagamento, tentativa_id)
        if pedido.status_pagamento == "pago" or tentativa.estado in {"pago", "recusado", "pendente"}:
            return resposta_publica(pedido, tentativa)
        agora = datetime.now(timezone.utc)
        if _envio_em_andamento(tentativa, agora):
            # Outra chamada já é responsável por este envio: não duplica a chamada
            # nem decide o desfecho por ela.
            return resposta_publica(pedido, tentativa)
        # Achar a tentativa criada NÃO prova que ela foi enviada: só o registro de envio
        # (ou estado/order_id de antes desse registro existir) indica que o MP pode ter
        # recebido o pedido.
        era_incerto = (tentativa.envio_iniciado_em is not None or tentativa.estado == "incerto"
                       or tentativa.order_id is not None)
        pedido_envio = SimpleNamespace(id=pedido.id, total=pedido.total)
        tentativa_envio = SimpleNamespace(id=tentativa.id, pedido_id=tentativa.pedido_id,
                                         dados_integracao=tentativa.dados_integracao)
        tentativa.envio_iniciado_em = agora
        tentativa.envio_responsavel = chamada_id
        tentativa.envio_concluido_em = None
        tentativa.atualizado_em = agora
        session.commit()

    # Fase 2b: chamada externa sem trava de pedido nem transação aberta.
    resposta, falha_conexao = None, False
    try:
        resposta = _criar_no_mp(pedido_envio, tentativa_envio, corpo)
    except requests.RequestException:
        falha_conexao = True

    # Fase 2c: só a chamada responsável registra o desfecho.
    with Session() as session:
        pedido = buscar_pedido(session, pedido_id, corpo.uuid_client)
        tentativa = session.get(TentativaPagamento, tentativa_id)
        if tentativa.envio_responsavel != chamada_id:
            return resposta_publica(pedido, tentativa)
        tentativa.envio_concluido_em = datetime.now(timezone.utc)
        if pedido.status_pagamento == "pago" or tentativa.estado in {"pago", "recusado"}:
            # Webhook ou conciliação decidiu enquanto esta chamada esperava o MP.
            session.commit()
            return resposta_publica(pedido, tentativa)
        if falha_conexao:
            # O pedido pode ter chegado ao MP: reserva preservada até confirmar o resultado.
            _marcar_incerto(tentativa)
            session.commit()
            return resposta_publica(pedido, tentativa)
        if resposta.status_code not in (200, 201):
            # Erros de validação não criam uma order; conflitos e falhas de rede
            # continuam incertos. Só recusa definitiva de um PRIMEIRO envio libera a reserva.
            if (resposta.status_code in (400, 422) and not era_incerto
                    and tentativa.estado == "preparado"):
                tentativa.estado = "recusado"
                encerrar_reserva(session, tentativa, pago=False)
                session.commit()
                raise HTTPException(422, "O pagamento não foi aceito. Confira os dados e tente novamente.")
            # Um conflito pode esconder uma order de uma requisição anterior. Nunca liberar nova
            # cobrança automaticamente sem confirmação de estado terminal da order.
            _marcar_incerto(tentativa)
            session.commit()
            raise HTTPException(502, "Não foi possível confirmar a cobrança. Consulte o pagamento antes de tentar novamente.")
        try:
            dados = resposta.json()
            if not isinstance(dados, dict):
                raise ValueError
            with session.begin_nested():
                aplicar_order(session, pedido, tentativa, dados)
        except (ValueError, HTTPException):
            _marcar_incerto(tentativa)
            session.commit()
            raise HTTPException(502, "Não foi possível conferir a cobrança. Aguarde a confirmação.")
        session.commit()
        return resposta_publica(pedido, tentativa)


def consultar_pagamento(pedido_id, cliente_uuid, atualizar=False):
    # Uma consulta manual após o prazo também acorda a conciliação. A chamada
    # externa acontece fora da transação que trava o pedido.
    expirada = None
    if atualizar:
        with Session() as session:
            pedido = buscar_pedido(session, pedido_id, cliente_uuid)
            tentativa = (session.query(TentativaPagamento).filter_by(pedido_id=pedido.id)
                         .order_by(TentativaPagamento.criado_em.desc()).first())
            if (pedido.status_pagamento != "pago" and tentativa and tentativa.order_id
                    and tentativa.estado in {"pendente", "incerto", "preparado"}
                    and tentativa.pix_limite_em and em_utc(tentativa.pix_limite_em) <= datetime.now(timezone.utc)):
                expirada = (tentativa.id, tentativa.order_id)
        if expirada:
            from src.services.conciliacao_estoque import conciliar_tentativa
            conciliar_tentativa(*expirada)
            atualizar = False
    with Session() as session:
        pedido = buscar_pedido(session, pedido_id, cliente_uuid)
        tentativa = (session.query(TentativaPagamento).filter_by(pedido_id=pedido.id)
                     .order_by(TentativaPagamento.criado_em.desc()).first())
        if pedido.status_pagamento == "pago":
            return resposta_publica(pedido, tentativa)
        order_id = tentativa.order_id if tentativa else pedido.id_pagamento_externo
        if not order_id or (tentativa and not atualizar):
            return resposta_publica(pedido, tentativa)
        # O status não cria cobrança nem repete POST de pagamento.
        dados = consultar_order(order_id)
        if tentativa:
            aplicar_order(session, pedido, tentativa, dados)
            session.commit()
            return resposta_publica(pedido, tentativa)
        # Pedidos criados antes da migração continuam associados à mesma cobrança.
        try:
            valor = Decimal(str(dados.get("total_amount")))
        except (InvalidOperation, ValueError, TypeError):
            raise HTTPException(502, "Resposta inválida do pagamento anterior.")
        if (dados.get("id") != order_id or dados.get("external_reference") != str(pedido.id)
                or not valor.is_finite() or valor != pedido.total):
            raise HTTPException(502, "Não foi possível conferir o pagamento anterior.")
        if dados.get("status") == "processed" and dados.get("status_detail") == "accredited":
            pedido.status_pagamento = "pago"
            pedido.pago_em = datetime.now(timezone.utc)
            pedido.codigo_retirada = pedido.codigo_retirada or str(uuid.uuid4())
            session.commit()
            return resposta_publica(pedido)
        pagamentos = dados.get("transactions", {}).get("payments", [])
        pix = next((p.get("payment_method", {}) for p in pagamentos
                    if p.get("payment_method", {}).get("id") == "pix"), None)
        if pix:
            return {**resposta_publica(pedido), "status": "pendente", "metodo": "pix",
                    "qr_code": pix.get("qr_code")}
        return {**resposta_publica(pedido), "status": "legado",
                "checkout_url": dados.get("checkout_url")}


def receber_order_transparente(dados):
    ref = dados.get("external_reference", "")
    match = re.fullmatch(r"supbar-([0-9]+)-([a-f0-9-]{36})", ref) if isinstance(ref, str) else None
    if not match:
        return False
    with Session() as session:
        pedido = session.query(Pedido).filter_by(id=int(match[1])).with_for_update().first()
        tentativa = session.get(TentativaPagamento, match[2])
        if not pedido or not tentativa or tentativa.pedido_id != pedido.id:
            return True
        aplicar_order(session, pedido, tentativa, dados)
        session.commit()
    return True
