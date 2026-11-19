"""Estoque de um estabelecimento. Todas as escritas usam a mesma trava transacional.

Ordem: pedido (quando existir), trava de estoque, produtos. Administração nunca
trava pedidos. Nenhuma chamada ao MP acontece sob a trava de estoque.
"""
from collections import defaultdict

from fastapi import HTTPException
from sqlalchemy import text

from models.models import Cardapio, ComponenteCombo, MovimentoEstoque, Pedido, TentativaPagamento

LIMIAR_ULTIMAS = 20


def travar(session):
    if session.get_bind().dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(1937072722)"))


def catalogo(session):
    produtos = {p.id: p for p in session.query(Cardapio).populate_existing().all()}
    receitas = defaultdict(list)
    for linha in session.query(ComponenteCombo).all():
        receitas[linha.combo_id].append((linha.componente_id, linha.quantidade))
    return produtos, receitas


def disponibilidade(produto, produtos, receitas):
    if produto.excluido or not produto.disponivel:
        return 0
    componentes = receitas.get(produto.id, [])
    if componentes:
        saldos = []
        for componente_id, quantidade in componentes:
            componente = produtos.get(componente_id)
            if (not componente or componente.excluido or not componente.disponivel
                    or componente.tipo == "Combos" or componente.estoque_quantidade is None):
                return 0
            saldos.append(max(0, componente.estoque_quantidade - componente.estoque_reservado) // quantidade)
        return min(saldos)
    if produto.estoque_quantidade is None:
        return None
    return max(0, produto.estoque_quantidade - produto.estoque_reservado)


def sinal_publico(produto, produtos, receitas):
    livre = disponibilidade(produto, produtos, receitas)
    return {"esgotado": livre == 0, "estoque_baixo": livre is not None and 1 <= livre <= LIMIAR_ULTIMAS}


def necessidades(session, itens):
    produtos, receitas = catalogo(session)
    demanda = defaultdict(int)
    for item_id, quantidade in itens.items():
        produto = produtos.get(item_id)
        if not produto or produto.excluido or not produto.disponivel:
            raise HTTPException(409, "Um item não está mais disponível. Atualize o cardápio.")
        composicao = receitas.get(item_id, [])
        if composicao:
            for componente_id, unidades in composicao:
                componente = produtos.get(componente_id)
                if (not componente or componente.excluido or not componente.disponivel
                        or componente.tipo == "Combos" or componente.estoque_quantidade is None):
                    raise HTTPException(409, f"O combo {produto.nome} está indisponível.")
                demanda[componente_id] += quantidade * unidades
        elif produto.estoque_quantidade is not None:
            demanda[item_id] += quantidade
    for item_id, quantidade in demanda.items():
        produto = produtos[item_id]
        if produto.estoque_quantidade - produto.estoque_reservado < quantidade:
            raise HTTPException(409, f"Quantidade indisponível para {produto.nome}. Atualize o cardápio e tente uma quantidade menor.")
    return dict(demanda), produtos


def movimento(session, produto, motivo, saldo_delta=0, reserva_delta=0, tentativa=None, observacao=None):
    produto.estoque_versao += 1
    session.add(MovimentoEstoque(produto_id=produto.id, produto_nome=produto.nome,
        motivo=motivo, saldo_delta=saldo_delta, reserva_delta=reserva_delta,
        saldo_apos=produto.estoque_quantidade, reservado_apos=produto.estoque_reservado,
        pedido_id=tentativa.pedido_id if tentativa else None,
        tentativa_id=tentativa.id if tentativa else None, observacao=observacao))


def itens_pedido(pedido):
    itens = defaultdict(int)
    for linha in pedido.itens:
        itens[linha.item_cardapio] += linha.quantidade
    return dict(itens)


def reservar(session, pedido, tentativa):
    if tentativa.estoque_estado is not None:
        return
    travar(session)
    demanda, produtos = necessidades(session, itens_pedido(pedido))
    tentativa.estoque_reserva = {str(chave): valor for chave, valor in demanda.items()}
    tentativa.estoque_estado = "reservado"
    session.flush()
    for item_id, quantidade in sorted(demanda.items()):
        produto = produtos[item_id]
        produto.estoque_reservado += quantidade
        movimento(session, produto, "reserva", reserva_delta=quantidade, tentativa=tentativa)


def encerrar_reserva(session, tentativa, pago):
    if tentativa.estoque_estado is None:  # Cobranças anteriores ao controle.
        return
    if tentativa.estoque_estado == "vendido":
        return
    if tentativa.estoque_estado == "liberado":
        if pago and tentativa.estoque_reserva:
            # Uma transição inesperada do provedor nunca gera retirada sem conferência.
            raise HTTPException(409, "Pagamento requer conciliação de estoque pelo estabelecimento.")
        return
    travar(session)
    produtos = {p.id: p for p in session.query(Cardapio).populate_existing().all()}
    for chave, quantidade in (tentativa.estoque_reserva or {}).items():
        produto = produtos.get(int(chave))
        if not produto or produto.estoque_reservado < quantidade or produto.estoque_quantidade is None:
            raise HTTPException(409, "A reserva de estoque precisa ser conferida pelo estabelecimento.")
    for chave, quantidade in sorted((tentativa.estoque_reserva or {}).items(), key=lambda par: int(par[0])):
        produto = produtos[int(chave)]
        produto.estoque_reservado -= quantidade
        if pago:
            produto.estoque_quantidade -= quantidade
        movimento(session, produto, "venda" if pago else "liberacao",
            saldo_delta=-quantidade if pago else 0, reserva_delta=-quantidade, tentativa=tentativa)
    tentativa.estoque_estado = "vendido" if pago else "liberado"


def conferir_ativacao(session):
    # Ativação inicial não pode ignorar cobranças que nasceram sem reserva.
    for tentativa in session.query(TentativaPagamento).filter(
        TentativaPagamento.estado.in_(["preparado", "pendente", "incerto"])
    ).all():
        if not tentativa.estoque_reserva:
            raise HTTPException(409, f"Conclua ou concilie o pagamento do pedido #{tentativa.pedido_id} antes de ativar este controle.")
    legados = session.query(Pedido).filter(Pedido.id_pagamento_externo.isnot(None),
        Pedido.status_pagamento == "aguardando_pagamento").all()
    for pedido in legados:
        if not session.query(TentativaPagamento.id).filter_by(pedido_id=pedido.id).first():
            raise HTTPException(409, f"Concilie o pagamento antigo do pedido #{pedido.id} antes de ativar o estoque.")


def conferir_tipo(session, produto, tipo):
    if produto.tipo == tipo:
        return
    if (produto.estoque_quantidade is not None or session.query(ComponenteCombo).filter(
            (ComponenteCombo.combo_id == produto.id) | (ComponenteCombo.componente_id == produto.id)).first()):
        raise HTTPException(409, "Produto com estoque ou composição não pode mudar de categoria. Cadastre outro produto.")


def conferir_versao(produto, versao):
    if produto.estoque_versao != versao:
        raise HTTPException(409, "O estoque mudou. Atualize os saldos antes de salvar novamente.")
