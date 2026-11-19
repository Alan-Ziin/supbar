import hashlib
from datetime import datetime, timezone

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from models.models import Bartender, SessaoBartender, SessaoDono
from src import config
from src.database import Session

autenticacao = HTTPBearer(auto_error=False)


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def exigir_sessao_dono(
    credencial: HTTPAuthorizationCredentials | None = Depends(autenticacao),
):
    erro = HTTPException(401, "Sessão do dono inválida ou expirada.",
                         headers={"WWW-Authenticate": "Bearer"})
    if not config.DONO_API_KEY or not credencial or len(credencial.credentials) != 43:
        raise erro
    resumo = hash_token(credencial.credentials)
    with Session() as session:
        acesso = session.query(SessaoDono).filter(
            SessaoDono.token_hash == resumo,
            SessaoDono.chave_hash == hash_token(config.DONO_API_KEY),
            SessaoDono.expira_em > datetime.now(timezone.utc),
        ).first()
        if not acesso:
            raise erro
        return {"tipo": "sessao_dono", "token_hash": resumo, "expira_em": acesso.expira_em}


def dados_bartender(bartender):
    return {
        "id": bartender.id,
        "nome": bartender.nome,
        "sobrenome": bartender.sobrenome,
        "login": bartender.login,
        "ativo": bartender.ativo,
        "criado_em": bartender.criado_em,
    }


def exigir_sessao_bartender(
    credencial: HTTPAuthorizationCredentials | None = Depends(autenticacao),
):
    erro = HTTPException(
        status_code=401,
        detail="Sessão inválida ou expirada.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if not credencial or len(credencial.credentials) != 43:
        raise erro

    resumo = hash_token(credencial.credentials)

    with Session() as session:
        bartender = (
            session.query(Bartender)
            .join(
                SessaoBartender,
                SessaoBartender.bartender_id == Bartender.id,
            )
            .filter(
                SessaoBartender.token_hash == resumo,
                SessaoBartender.expira_em > datetime.now(timezone.utc),
                Bartender.ativo.is_(True),
            )
            .first()
        )

        if not bartender:
            raise erro

        return {
            "token_hash": resumo,
            "bartender": dados_bartender(bartender),
        }
