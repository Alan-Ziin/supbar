"""Festas e indicadores derivados dos pagamentos já confirmados pelo SUPBAR."""
import hashlib
import json
import math
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import HTTPException
from sqlalchemy import case, func, select, text

from models.models import Cardapio, FestaVendas, ItemPedido, Pedido, TentativaPagamento


def agora_utc():
    return datetime.now(timezone.utc)


def em_utc(data):
    return data.replace(tzinfo=timezone.utc) if data.tzinfo is None else data.astimezone(timezone.utc)


def moeda(valor):
    return str(Decimal(valor or 0).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def travar_festas(session):
    # Uma janela aberta por estabelecimento. Independente da trava de estoque.
    if session.bind.dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(1937072725)"))


def estado(festa, agora):
    if festa.cancelada_em:
        return "cancelada"
    if festa.fim_em:
        return "encerrada"
    return "agendada" if em_utc(festa.inicio_em) > agora else "em_andamento"


def dados_festa(festa, agora):
    return {
        "id": festa.id, "nome": festa.nome,
        "inicio_em": em_utc(festa.inicio_em),
        "fim_em": em_utc(festa.fim_em) if festa.fim_em else None,
        "estado": estado(festa, agora), "versao": festa.versao,
    }


def buscar_festa(session, festa_id):
    festa = session.get(FestaVendas, str(festa_id))
    if not festa:
        raise HTTPException(404, "Festa não encontrada.")
    return festa


def conferir_janela(session, inicio, ignorar=None):
    abertas = session.query(FestaVendas).filter(
        FestaVendas.cancelada_em.is_(None), FestaVendas.fim_em.is_(None))
    if ignorar:
        abertas = abertas.filter(FestaVendas.id != ignorar)
    if abertas.first():
        raise HTTPException(409, "Encerre a festa atual ou cancele o agendamento antes de criar outra.")
    # Não reatribui vendas já incluídas numa festa encerrada.
    anteriores = session.query(FestaVendas).filter(
        FestaVendas.cancelada_em.is_(None), FestaVendas.fim_em > inicio)
    if ignorar:
        anteriores = anteriores.filter(FestaVendas.id != ignorar)
    if anteriores.first():
        raise HTTPException(409, "O início sobrepõe uma festa existente. Escolha um horário após seu encerramento.")


def criar_festa(session, corpo):
    travar_festas(session)
    inicio_pedido = em_utc(corpo.inicio_em) if corpo.inicio_em else None
    assinatura = hashlib.sha256(json.dumps({
        "nome": corpo.nome,
        "inicio_em": inicio_pedido.isoformat() if inicio_pedido else None,
    }, sort_keys=True).encode()).hexdigest()
    existente = session.get(FestaVendas, str(corpo.id))
    if existente:
        if existente.criacao_hash != assinatura:
            raise HTTPException(409, "Esta identificação já foi usada com outros dados.")
        return existente
    inicio = inicio_pedido or agora_utc()
    conferir_janela(session, inicio)
    festa = FestaVendas(id=str(corpo.id), nome=corpo.nome, inicio_em=inicio,
                        criacao_hash=assinatura)
    session.add(festa)
    session.commit()
    return festa


def resumo_festa(session, festa, agora):
    resposta = {"festa": dados_festa(festa, agora), "servidor_agora": agora,
                "resumo": None, "por_horario": [], "produtos": [], "pagamentos": []}
    if estado(festa, agora) in {"agendada", "cancelada"}:
        return resposta
    inicio = em_utc(festa.inicio_em)
    limite = min(em_utc(festa.fim_em), agora) if festa.fim_em else agora
    # Nunca usa criação do pedido ou retirada como se fossem data de venda.
    metodo = (select(TentativaPagamento.metodo).where(
        TentativaPagamento.pedido_id == Pedido.id, TentativaPagamento.estado == "pago")
        .order_by(TentativaPagamento.criado_em.desc(), TentativaPagamento.id.desc())
        .limit(1).correlate(Pedido).scalar_subquery())
    vendas = (session.query(Pedido.id, Pedido.total, Pedido.pago_em, Pedido.status,
                            metodo.label("metodo"))
        .filter(Pedido.status_pagamento == "pago", Pedido.pago_em >= inicio,
                Pedido.pago_em < limite).subquery())
    quantidade, total, retirados = session.query(
        func.count(vendas.c.id), func.coalesce(func.sum(vendas.c.total), 0),
        func.coalesce(func.sum(case((vendas.c.status == "retirado", 1), else_=0)), 0)
    ).one()
    unidades = session.query(func.coalesce(func.sum(ItemPedido.quantidade), 0)).join(
        vendas, ItemPedido.pedido_id == vendas.c.id).scalar()
    resposta["resumo"] = {
        "vendas_brutas": moeda(total), "pedidos_pagos": quantidade,
        "ticket_medio": moeda(total / quantidade if quantidade else 0),
        "unidades_vendidas": int(unidades), "pedidos_retirados": int(retirados),
        "aguardando_retirada": quantidade - int(retirados),
    }
    # Preços históricos da linha do pedido, inclusive para produtos excluídos.
    produtos = session.query(
        Cardapio.id, Cardapio.nome, func.sum(ItemPedido.quantidade).label("quantidade"),
        func.sum(ItemPedido.preco_unitario * ItemPedido.quantidade).label("total")
    ).join(ItemPedido, ItemPedido.item_cardapio == Cardapio.id).join(
        vendas, ItemPedido.pedido_id == vendas.c.id).group_by(Cardapio.id, Cardapio.nome)
    resposta["produtos"] = [
        {"id": p.id, "nome": p.nome, "quantidade": int(p.quantidade), "total": moeda(p.total)}
        for p in produtos.order_by(text("quantidade DESC"), Cardapio.id).limit(10)
    ]
    resposta["pagamentos"] = [
        {"metodo": metodo or "nao_informado", "pedidos": pedidos, "total": moeda(valor)}
        for metodo, pedidos, valor in session.query(
            vendas.c.metodo, func.count(), func.sum(vendas.c.total))
        .group_by(vendas.c.metodo).order_by(vendas.c.metodo).all()
    ]
    # Até 48 intervalos, mesmo em períodos históricos longos. Sem carregar pedidos.
    duracao = max(0, (limite - inicio).total_seconds())
    segundos = max(3600, math.ceil(duracao / (48 * 3600)) * 3600)
    intervalos = [(inicio + timedelta(seconds=i * segundos),
                   min(inicio + timedelta(seconds=(i + 1) * segundos), limite))
                  for i in range(max(1, math.ceil(duracao / segundos)))]
    # Comparações de datetime preservam microssegundos também em SQLite.
    indice = case(*[(vendas.c.pago_em < ate, i) for i, (_, ate) in enumerate(intervalos)], else_=0)
    valores = {int(i): (q, v) for i, q, v in session.query(
        indice, func.count(), func.sum(vendas.c.total)).group_by(indice).all()}
    for i, (de, ate) in enumerate(intervalos):
        q, v = valores.get(i, (0, 0))
        resposta["por_horario"].append({
            "inicio_em": de, "fim_em": ate,
            "pedidos": q, "total": moeda(v),
        })
    return resposta
