from fastapi import APIRouter, Depends, HTTPException, Query, Response

from models.models import RegistroRetirada
from src.database import Session
from src.seguranca import exigir_chave_dono
from src.services.retiradas import dados_registro


def nao_armazenar_resposta(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/dono/retiradas",
    dependencies=[Depends(exigir_chave_dono), Depends(nao_armazenar_resposta)],
)


@router.get("")
def listar_retiradas(
    pedido_id: int | None = Query(default=None, ge=1),
    antes_de: int | None = Query(default=None, ge=1),
    limite: int = Query(default=20, ge=1, le=100),
):
    with Session() as session:
        consulta = session.query(RegistroRetirada)
        if pedido_id is not None:
            consulta = consulta.filter_by(pedido_id=pedido_id)
        if antes_de is not None:
            consulta = consulta.filter(RegistroRetirada.id < antes_de)
        registros = consulta.order_by(RegistroRetirada.id.desc()).limit(limite + 1).all()
        return {
            "registros": [dados_registro(item) for item in registros[:limite]],
            "proximo_cursor": registros[limite - 1].id if len(registros) > limite else None,
        }


@router.get("/{registro_id}")
def detalhar_retirada(registro_id: int):
    with Session() as session:
        registro = session.get(RegistroRetirada, registro_id)
        if not registro:
            raise HTTPException(404, "Registro de retirada não encontrado.")
        return dados_registro(registro, completo=True)
