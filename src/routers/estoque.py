import unicodedata
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func

from models.models import Cardapio, ComponenteCombo, MovimentoEstoque, TentativaPagamento
from src.database import Session
from src.seguranca import exigir_chave_dono
from src.services import estoque
from src.services.conciliacao_estoque import conciliar_pendentes, conciliar_tentativa


def sem_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/dono/estoque", dependencies=[Depends(exigir_chave_dono), Depends(sem_cache)])


@router.get("")
def listar():
    with Session() as session:
        estoque.travar(session)
        produtos, receitas = estoque.catalogo(session)
        return [{"id": p.id, "nome": p.nome, "tipo": p.tipo, "disponivel": p.disponivel,
                 "quantidade": p.estoque_quantidade, "reservado": p.estoque_reservado,
                 "livre": estoque.disponibilidade(p, produtos, receitas), "versao": p.estoque_versao,
                 "componentes": [{"item_id": item_id, "quantidade": q} for item_id, q in receitas.get(p.id, [])]}
                for p in sorted(produtos.values(), key=lambda p: p.id) if not p.excluido]


class Contagem(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    quantidade: int = Field(ge=0, le=1_000_000, strict=True)
    versao: int = Field(ge=0, strict=True)
    motivo: str = Field(min_length=3, max_length=200)


@router.post("/{item_id}/quantidade")
def ajustar(item_id: int, corpo: Contagem):
    with Session() as session:
        estoque.travar(session)
        produto = session.get(Cardapio, item_id)
        if not produto or produto.excluido:
            raise HTTPException(404, "Produto não encontrado.")
        if produto.tipo == "Combos":
            raise HTTPException(422, "O estoque do combo é calculado pela composição.")
        estoque.conferir_versao(produto, corpo.versao)
        if produto.estoque_quantidade is None:
            estoque.conferir_ativacao(session)
        if corpo.quantidade < produto.estoque_reservado:
            raise HTTPException(409, "A contagem não pode ser menor que a quantidade reservada.")
        anterior = produto.estoque_quantidade or 0
        produto.estoque_quantidade = corpo.quantidade
        estoque.movimento(session, produto, "contagem_dono", saldo_delta=corpo.quantidade - anterior, observacao=corpo.motivo)
        session.commit()
        return {"ok": True}


class Componente(BaseModel):
    model_config = ConfigDict(extra="forbid")
    item_id: int = Field(gt=0, strict=True)
    quantidade: int = Field(gt=0, le=100, strict=True)


class Composicao(BaseModel):
    model_config = ConfigDict(extra="forbid")
    versao: int = Field(ge=0, strict=True)
    componentes: list[Componente] = Field(min_length=1, max_length=20)


@router.post("/{item_id}/composicao")
def compor(item_id: int, corpo: Composicao):
    with Session() as session:
        estoque.travar(session)
        produto = session.get(Cardapio, item_id)
        if not produto or produto.excluido:
            raise HTTPException(404, "Produto não encontrado.")
        if produto.tipo != "Combos":
            raise HTTPException(422, "Somente combos têm composição.")
        estoque.conferir_versao(produto, corpo.versao)
        existente = session.query(ComponenteCombo).filter_by(combo_id=item_id).first()
        if not existente:
            estoque.conferir_ativacao(session)
        ids = [item.item_id for item in corpo.componentes]
        if len(set(ids)) != len(ids):
            raise HTTPException(422, "Cada componente deve aparecer uma única vez.")
        for item in corpo.componentes:
            componente = session.get(Cardapio, item.item_id)
            if (not componente or componente.excluido or componente.tipo == "Combos"
                    or componente.estoque_quantidade is None):
                raise HTTPException(422, "Escolha componentes com estoque cadastrado. Um combo não pode conter outro combo.")
        session.query(ComponenteCombo).filter_by(combo_id=item_id).delete()
        for item in corpo.componentes:
            session.add(ComponenteCombo(combo_id=item_id, componente_id=item.item_id, quantidade=item.quantidade))
        estoque.movimento(session, produto, "composicao_dono", observacao=", ".join(f"{item.item_id}x{item.quantidade}" for item in corpo.componentes)[:200])
        session.commit()
        return {"ok": True}


@router.get("/movimentos")
def movimentos(
    antes_de: int | None = Query(None, ge=1),
    limite: int = Query(20, ge=1, le=100),
    tipo: Literal["contagem_dono", "composicao_dono", "reserva", "liberacao", "venda"] | None = Query(None),
    produto: str = Query("", max_length=100),
):
    with Session() as session:
        consulta = session.query(MovimentoEstoque)
        if tipo:
            consulta = consulta.filter(MovimentoEstoque.motivo == tipo)
        busca = "".join(c for c in unicodedata.normalize("NFD", produto.strip().lower()) if not unicodedata.combining(c))
        if busca:
            # PostgreSQL: ignora acentos sem depender da extensão unaccent.
            acentos = "áàâãäéèêëíìîïóòôõöúùûüçñ"
            simples = "aaaaaeeeeiiiiooooouuuucn"
            marcas = "".join(chr(c) for c in range(0x0300, 0x0370))
            nome = func.translate(func.lower(MovimentoEstoque.produto_nome), acentos + marcas, simples)
            consulta = consulta.filter(nome.contains(busca, autoescape=True))
        if antes_de:
            consulta = consulta.filter(MovimentoEstoque.id < antes_de)
        linhas = consulta.order_by(MovimentoEstoque.id.desc()).limit(limite + 1).all()
        return {"registros": [{"id": l.id, "produto": l.produto_nome, "pedido_id": l.pedido_id,
            "motivo": l.motivo, "saldo_delta": l.saldo_delta, "reserva_delta": l.reserva_delta,
            "saldo_apos": l.saldo_apos, "reservado_apos": l.reservado_apos,
            "observacao": l.observacao, "criado_em": l.criado_em} for l in linhas[:limite]],
            "proximo_cursor": linhas[limite - 1].id if len(linhas) > limite else None}


@router.get("/pendencias")
def pendencias():
    with Session() as session:
        return [{"tentativa_id": t.id, "pedido_id": t.pedido_id, "order_id": t.order_id,
                 "estado": t.estado, "referencia": f"supbar-{t.pedido_id}-{t.id}"}
                for t in session.query(TentativaPagamento).filter(
                    TentativaPagamento.estado.in_(["preparado", "pendente", "incerto"])
                ).order_by(TentativaPagamento.criado_em).limit(100).all()]


class Conciliar(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tentativa_id: UUID
    order_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,50}$")


@router.post("/conciliar")
def conciliar(corpo: Conciliar):
    return conciliar_tentativa(str(corpo.tentativa_id), corpo.order_id)


@router.post("/sincronizar")
def sincronizar(background_tasks: BackgroundTasks):
    background_tasks.add_task(conciliar_pendentes)
    return {"ok": True}
