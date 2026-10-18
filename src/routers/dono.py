from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from models.models import Bartender, Cardapio, NovoItem
from src.database import Session
from src.seguranca import exigir_chave_dono

router = APIRouter(
    prefix="/dono",
    dependencies=[Depends(exigir_chave_dono)],
)


def dados_produto(item):
    return {
        "id": item.id,
        "nome": item.nome,
        "preco": str(item.preco),
        "tipo": item.tipo,
        "disponivel": item.disponivel,
    }


def preencher_produto(produto, dados):
    nome = dados.nome.strip()
    tipo = dados.tipo.strip()

    if not nome or len(nome) > 100:
        raise HTTPException(
            status_code=422,
            detail="Nome deve ter entre 1 e 100 caracteres.",
        )

    if not tipo or len(tipo) > 50:
        raise HTTPException(
            status_code=422,
            detail="Categoria inválida.",
        )

    produto.nome = nome
    produto.preco = dados.preco
    produto.tipo = tipo
    produto.disponivel = dados.disponivel


@router.get("/verificar")
def verificar_chave():
    return {"ok": True}


@router.get("/cardapio")
def listar_itens():
    with Session() as session:
        itens = session.query(Cardapio).order_by(Cardapio.id).all()
        return [dados_produto(item) for item in itens]


@router.post("/cardapio")
def criar_item(item: NovoItem):
    with Session() as session:
        produto = Cardapio()
        preencher_produto(produto, item)
        session.add(produto)
        session.commit()
        return dados_produto(produto)


@router.post("/cardapio/{item_id}/editar")
def editar_item(item_id: int, corpo: NovoItem):
    with Session() as session:
        produto = session.get(Cardapio, item_id)

        if not produto:
            raise HTTPException(
                status_code=404,
                detail="Produto não encontrado",
            )

        preencher_produto(produto, corpo)
        session.commit()
        return dados_produto(produto)


class AlterarDisponibilidade(BaseModel):
    disponivel: bool


@router.post("/cardapio/{item_id}/disponibilidade")
def alterar_disponibilidade(
    item_id: int,
    corpo: AlterarDisponibilidade,
):
    with Session() as session:
        produto = session.get(Cardapio, item_id)

        if not produto:
            raise HTTPException(
                status_code=404,
                detail="Produto não encontrado",
            )

        produto.disponivel = corpo.disponivel
        session.commit()
        return dados_produto(produto)
    
@router.get("/bartenders")
def listar_bartenders():
    with Session() as session:
        bartenders = (
            session.query(Bartender)
            .order_by(Bartender.nome, Bartender.sobrenome, Bartender.id)
            .all()
        )

        return [
            {
                "id": bartender.id,
                "nome": bartender.nome,
                "sobrenome": bartender.sobrenome,
                "login": bartender.login,
                "ativo": bartender.ativo,
                "criado_em": bartender.criado_em,
            }
            for bartender in bartenders
        ]