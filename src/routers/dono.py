from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from models.models import Bartender, Cardapio, NovoItem, SessaoBartender
from src.database import Session
from src.seguranca import exigir_chave_dono
from src.services.imagens import enfileirar_exclusao, processar_exclusoes
from src.services.estoque import travar, conferir_tipo
import uuid

from src.limites import limiter
from src.senhas import (
    base_login_bartender,
    gerar_hash_senha,
    gerar_senha_bartender,
)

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
        "imagem_url": item.imagem_url,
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
def verificar_chave(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"ok": True}


@router.get("/cardapio")
def listar_itens():
    with Session() as session:
        itens = (session.query(Cardapio).filter_by(excluido=False).order_by(Cardapio.id).all())
        return [dados_produto(item) for item in itens]
        
@router.post("/cardapio")
def criar_item(item: NovoItem):
    with Session() as session:
        travar(session)
        produto = Cardapio()
        preencher_produto(produto, item)
        session.add(produto)
        session.commit()
        return dados_produto(produto)


@router.post("/cardapio/{item_id}/editar")
def editar_item(item_id: int, corpo: NovoItem):
    with Session() as session:
        travar(session)
        produto = (
            session.query(Cardapio)
            .filter_by(id=item_id, excluido=False)
            .with_for_update()
            .first()
        )

        if not produto:
            raise HTTPException(
                status_code=404,
                detail="Produto não encontrado",
            )

        conferir_tipo(session, produto, corpo.tipo)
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
        travar(session)
        produto = (
            session.query(Cardapio)
            .filter_by(id=item_id, excluido=False)
            .with_for_update()
            .first()
        )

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
        
class CriarBartender(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    nome: str = Field(min_length=1, max_length=80)
    sobrenome: str = Field(min_length=1, max_length=100)


@router.post("/bartenders", status_code=201)
@limiter.limit("10/minute")
def criar_bartender(
    corpo: CriarBartender,
    request: Request,
    response: Response,
):
    senha = gerar_senha_bartender()
    senha_hash = gerar_hash_senha(senha)

    with Session() as session:
        bartender = Bartender(
            nome=corpo.nome,
            sobrenome=corpo.sobrenome,
            login=f"cadastro-{uuid.uuid4().hex}",
            senha_hash=senha_hash,
            ativo=True,
        )
        session.add(bartender)
        session.flush()

        base = base_login_bartender(corpo.nome, corpo.sobrenome)
        bartender.login = f"{base}.{bartender.id}"
        session.commit()

        response.headers["Cache-Control"] = "no-store"

        return {
            "id": bartender.id,
            "nome": bartender.nome,
            "sobrenome": bartender.sobrenome,
            "login": bartender.login,
            "ativo": bartender.ativo,
            "criado_em": bartender.criado_em,
            "senha_inicial": senha,
        }
        
class AlterarStatusBartender(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ativo: bool = Field(strict=True)

@router.post("/bartenders/{bartender_id}/status")
@limiter.limit("20/minute")
def alterar_status_bartender(
    bartender_id: int,
    corpo: AlterarStatusBartender,
    request: Request,
    response: Response,
):  
    with Session() as session:
        bartender = (
            session.query(Bartender)
            .filter_by(id=bartender_id)
            .with_for_update()
            .first()
        )

        if not bartender:
            raise HTTPException(
                status_code=404,
                detail="Bartender não encontrado.",
            )

        bartender.ativo = corpo.ativo

        if not corpo.ativo:
            session.query(SessaoBartender).filter_by(
                bartender_id=bartender.id
            ).delete(synchronize_session=False)

        session.commit()

        response.headers["Cache-Control"] = "no-store"

        return {
            "id": bartender.id,
            "nome": bartender.nome,
            "sobrenome": bartender.sobrenome,
            "login": bartender.login,
            "ativo": bartender.ativo,
            "criado_em": bartender.criado_em,
        }

@router.post("/bartenders/{bartender_id}/redefinir-senha")
@limiter.limit("10/minute")
def redefinir_senha_bartender(
    bartender_id: int,
    request: Request,
    response: Response,
):
    with Session() as session:
        bartender = (
            session.query(Bartender)
            .filter_by(id=bartender_id)
            .with_for_update()
            .first()
        )

        if not bartender:
            raise HTTPException(
                status_code=404,
                detail="Bartender não encontrado.",
            )

        senha = gerar_senha_bartender()
        bartender.senha_hash = gerar_hash_senha(senha)

        session.query(SessaoBartender).filter_by(
            bartender_id=bartender.id
        ).delete(synchronize_session=False)

        session.commit()

        response.headers["Cache-Control"] = "no-store"

        return {
            "id": bartender.id,
            "nome": bartender.nome,
            "sobrenome": bartender.sobrenome,
            "login": bartender.login,
            "ativo": bartender.ativo,
            "criado_em": bartender.criado_em,
            "senha_inicial": senha,
        }
        
@router.post("/cardapio/{item_id}/excluir")
def excluir_item(item_id: int, background_tasks: BackgroundTasks):
    with Session() as session:
        travar(session)
        produto = (
            session.query(Cardapio)
            .filter_by(id=item_id)
            .with_for_update()
            .first()
        )

        if not produto:
            raise HTTPException(
                status_code=404,
                detail="Produto não encontrado",
            )

        produto.excluido = True
        produto.disponivel = False
        enfileirar_exclusao(session, produto.imagem_public_id, produto.imagem_url)
        produto.imagem_url, produto.imagem_public_id = None, None
        session.commit()

        background_tasks.add_task(processar_exclusoes)

        return {
            "id": produto.id,
            "excluido": True,
        }
