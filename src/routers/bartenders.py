import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from models.models import Bartender, SessaoBartender
from src.database import Session
from src.limites import limiter
from src.senhas import gerar_hash_senha, verificar_senha
from src.sessoes import (
    dados_bartender,
    exigir_sessao_bartender,
    hash_token,
)

router = APIRouter(prefix="/bartenders")

# Permite verificar uma senha mesmo quando o login não existe.
HASH_FICTICIO = gerar_hash_senha(secrets.token_urlsafe(32))


class LoginBartender(BaseModel):
    model_config = ConfigDict(extra="forbid")

    login: str = Field(min_length=1, max_length=120)
    senha: str = Field(min_length=1, max_length=128)


@router.post("/login")
@limiter.limit("10/minute")
def entrar(
    corpo: LoginBartender,
    request: Request,
    response: Response,
):
    with Session() as session:
        bartender = (
            session.query(Bartender)
            .filter_by(login=corpo.login.strip().lower())
            .with_for_update()
            .first()
        )

        valido = verificar_senha(
            corpo.senha,
            bartender.senha_hash if bartender else HASH_FICTICIO,
        )

        if not valido or not bartender or not bartender.ativo:
            raise HTTPException(
                status_code=401,
                detail="Login ou senha inválidos.",
            )

        token = secrets.token_urlsafe(32)
        expira_em = datetime.now(timezone.utc) + timedelta(hours=8)

        session.add(
            SessaoBartender(
                token_hash=hash_token(token),
                bartender_id=bartender.id,
                expira_em=expira_em,
            )
        )

        conta = dados_bartender(bartender)
        session.commit()

        response.headers["Cache-Control"] = "no-store"

        return {
            "access_token": token,
            "token_type": "bearer",
            "expires_in": 28800,
            "bartender": conta,
        }


@router.get("/me")
def minha_conta(
    response: Response,
    acesso: dict = Depends(exigir_sessao_bartender),
):
    response.headers["Cache-Control"] = "no-store"
    return acesso["bartender"]


@router.post("/logout")
def sair(
    response: Response,
    acesso: dict = Depends(exigir_sessao_bartender),
):
    with Session() as session:
        session.query(SessaoBartender).filter_by(
            token_hash=acesso["token_hash"]
        ).delete(synchronize_session=False)

        session.commit()

    response.headers["Cache-Control"] = "no-store"
    return {"ok": True}