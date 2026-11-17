"""Registro de entregas: sem chamadas externas e sem dados pessoais no console."""
from datetime import datetime, timezone

from fastapi import HTTPException

from models.models import Bartender, RegistroRetirada, SessaoBartender, TentativaPagamento


def registrar_retirada(session, pedido, acesso):
    bartender = None
    if "bartender" in acesso:
        # Reconfere a sessão após obter a trava do pedido. O nome vem do banco,
        # nunca de campos enviados pelo navegador.
        bartender = (
            session.query(Bartender)
            .join(SessaoBartender, SessaoBartender.bartender_id == Bartender.id)
            .filter(
                Bartender.id == acesso["bartender"]["id"],
                Bartender.ativo.is_(True),
                SessaoBartender.token_hash == acesso["token_hash"],
                SessaoBartender.expira_em > datetime.now(timezone.utc),
            )
            .with_for_update(of=Bartender)
            .first()
        )
        if not bartender:
            raise HTTPException(401, "Sessão inválida ou expirada.")
    elif acesso.get("tipo") != "chave_bar":
        raise HTTPException(401, "Acesso do bar inválido ou ausente.")

    # Não usar a última tentativa indiscriminadamente: ela pode ter sido
    # recusada ou conter dados de outro pagador. Só a cobrança paga vinculada.
    tentativa = None
    if pedido.id_pagamento_externo:
        tentativa = session.query(TentativaPagamento).filter_by(
            pedido_id=pedido.id,
            order_id=pedido.id_pagamento_externo,
            estado="pago",
        ).first()

    registro = RegistroRetirada(
        pedido_id=pedido.id,
        bartender_id=bartender.id if bartender else None,
        bartender_nome=f"{bartender.nome} {bartender.sobrenome}" if bartender else None,
        bartender_login=bartender.login if bartender else None,
        origem="bartender" if bartender else "chave_bar",
        retirado_em=pedido.retirado_em,
        total=pedido.total,
        id_pagamento_externo=pedido.id_pagamento_externo,
        pagador_email=tentativa.pagador_email if tentativa else None,
        pagador_documento_tipo=tentativa.pagador_documento_tipo if tentativa else None,
        pagador_documento=tentativa.pagador_documento if tentativa else None,
        itens=[
            {"nome": linha.produto.nome, "quantidade": linha.quantidade,
             "preco_unitario": str(linha.preco_unitario)}
            for linha in pedido.itens
        ],
    )
    session.add(registro)
    return registro


def dados_registro(registro, completo=False):
    documento = registro.pagador_documento
    if documento and not completo:
        documento = "*" * (len(documento) - 4) + documento[-4:]
    return {
        "id": registro.id,
        "pedido_id": registro.pedido_id,
        "bartender": {
            "id": registro.bartender_id,
            "nome": registro.bartender_nome,
            "login": registro.bartender_login,
        } if registro.bartender_id is not None else None,
        "origem": registro.origem,
        "retirado_em": registro.retirado_em,
        "total": f"{registro.total:.2f}",
        "id_pagamento_externo": registro.id_pagamento_externo,
        "pagador": {
            "email": registro.pagador_email,
            "documento_tipo": registro.pagador_documento_tipo,
            "documento": documento,
        },
        "itens": registro.itens,
    }
