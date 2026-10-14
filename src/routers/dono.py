from fastapi import APIRouter, Depends

from src.seguranca import exigir_chave_dono

router = APIRouter(
    prefix="/dono",
    dependencies=[Depends(exigir_chave_dono)],
)


@router.get("/verificar")
def verificar_chave():
    return {"ok": True}