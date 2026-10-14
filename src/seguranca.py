import secrets

from fastapi import Depends, HTTPException
from fastapi.security import APIKeyHeader

from src.config import BAR_API_KEY, DONO_API_KEY

cabecalho_chave = APIKeyHeader(name="X-API-Key")


def exigir_chave_bar(chave: str = Depends(cabecalho_chave)):
    if not secrets.compare_digest(
        chave.encode(),
        BAR_API_KEY.encode(),
    ):
        raise HTTPException(
            status_code=401,
            detail="Chave inválida",
        )

def exigir_chave_dono(chave: str = Depends(cabecalho_chave)):
    if not DONO_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Acesso do dono não configurado",
        )

    if not secrets.compare_digest(
        chave.encode(),
        DONO_API_KEY.encode(),
    ):
        raise HTTPException(
            status_code=401,
            detail="Chave inválida",
        )