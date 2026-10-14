from fastapi import APIRouter, Depends

from models.models import Cardapio, NovoItem
from src.database import Session
from src.seguranca import exigir_chave_dono

router = APIRouter(
    prefix="/dono",
    dependencies=[Depends(exigir_chave_dono)],
)

@router.get("/verificar")
def verificar_chave():
    return {"ok": True}

@router.post("/cardapio")
def criar_item(item: NovoItem):
    novo_item = Cardapio(
        nome=item.nome,
        preco=item.preco,
        tipo=item.tipo,
        disponivel=item.disponivel,
    )

    with Session() as session:
        session.add(novo_item)
        session.commit()
        return {"id": novo_item.id}

@router.get("/cardapio")
def listar_itens():
    with Session() as session:
        itens = session.query(Cardapio).order_by(Cardapio.id).all()

        return [
            {
                "id": item.id,
                "nome": item.nome,
                "preco": str(item.preco),
                "tipo": item.tipo,
                "disponivel": item.disponivel,
            }
            for item in itens
        ]