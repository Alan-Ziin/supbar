import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response

from models.models import SessaoDono
from src import config
from src.database import Session
from src.limites import limiter
from src.seguranca import cabecalho_chave, exigir_chave_dono_inicial
from src.sessoes import exigir_sessao_dono, hash_token

router = APIRouter(prefix="/dono/sessoes")


@router.post("")
@limiter.limit("10/minute")
def entrar(request: Request, response: Response, chave: str | None = Depends(cabecalho_chave)):
    exigir_chave_dono_inicial(chave)
    token = secrets.token_urlsafe(32)
    with Session() as session:
        session.add(SessaoDono(
            token_hash=hash_token(token), chave_hash=hash_token(config.DONO_API_KEY),
            expira_em=datetime.now(timezone.utc) + timedelta(hours=8),
        ))
        session.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"access_token": token, "token_type": "bearer", "expires_in": 28800}


@router.post("/sair")
def sair(response: Response, acesso=Depends(exigir_sessao_dono)):
    with Session() as session:
        session.query(SessaoDono).filter_by(token_hash=acesso["token_hash"]).delete(synchronize_session=False)
        session.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"ok": True}
