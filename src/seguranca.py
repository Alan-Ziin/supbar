import secrets

from fastapi import Depends, HTTPException
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials

from src import config
from src.config import BAR_API_KEY
from src.sessoes import autenticacao, exigir_sessao_bartender, exigir_sessao_dono

cabecalho_chave = APIKeyHeader(
    name="X-API-Key",
    auto_error=False,
)


def exigir_chave_bar(
    chave: str | None = Depends(cabecalho_chave),
    credencial: HTTPAuthorizationCredentials | None = Depends(autenticacao),
):
    if credencial:
        return exigir_sessao_bartender(credencial)

    if chave and secrets.compare_digest(
        chave.encode(),
        BAR_API_KEY.encode(),
    ):
        return {"tipo": "chave_bar"}

    raise HTTPException(
        status_code=401,
        detail="Acesso do bar inválido ou ausente.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def exigir_chave_dono_inicial(
    chave: str | None = Depends(cabecalho_chave),
):
    if not config.DONO_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Acesso do dono não configurado",
        )

    if not chave or not secrets.compare_digest(
        chave.encode(),
        config.DONO_API_KEY.encode(),
    ):
        raise HTTPException(
            status_code=401,
            detail="Chave inválida",
        )


def exigir_chave_dono(
    chave: str | None = Depends(cabecalho_chave),
    credencial: HTTPAuthorizationCredentials | None = Depends(autenticacao),
):
    if credencial:
        return exigir_sessao_dono(credencial)
    exigir_chave_dono_inicial(chave)
    return {"tipo": "chave_dono"}
