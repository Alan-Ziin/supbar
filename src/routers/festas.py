from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from models.models import FestaVendas
from src.database import Session
from src.seguranca import exigir_chave_dono
from src.services.festas import (
    agora_utc, buscar_festa, conferir_janela, criar_festa, dados_festa,
    em_utc, estado, resumo_festa, travar_festas,
)


def sem_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/dono/festas", dependencies=[Depends(exigir_chave_dono), Depends(sem_cache)])


class NovaFesta(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    id: UUID
    nome: str = Field(min_length=1, max_length=120)
    inicio_em: AwareDatetime | None = None


class EditarFesta(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    nome: str = Field(min_length=1, max_length=120)
    inicio_em: AwareDatetime
    versao: int = Field(ge=0)


@router.get("")
def listar(pagina: int = Query(1, ge=1), limite: int = Query(20, ge=1, le=50)):
    agora = agora_utc()
    with Session() as session:
        consulta = session.query(FestaVendas)
        total = consulta.count()
        festas = consulta.order_by(FestaVendas.criado_em.desc(), FestaVendas.id.desc()).offset(
            (pagina - 1) * limite).limit(limite).all()
        aberta = consulta.filter(FestaVendas.fim_em.is_(None), FestaVendas.cancelada_em.is_(None)).first()
        return {"festas": [dados_festa(f, agora) for f in festas],
                "aberta": dados_festa(aberta, agora) if aberta else None,
                "pagina": pagina, "total": total, "tem_proxima": pagina * limite < total,
                "servidor_agora": agora}


@router.post("", status_code=201)
def criar(corpo: NovaFesta):
    with Session() as session:
        festa = criar_festa(session, corpo)
        return dados_festa(festa, agora_utc())


@router.get("/{festa_id}/dashboard")
def dashboard(festa_id: UUID):
    with Session() as session:
        if session.bind.dialect.name == "postgresql":
            # Todos os indicadores leem a mesma fotografia transacional.
            session.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        return resumo_festa(session, buscar_festa(session, festa_id), agora_utc())


@router.post("/{festa_id}/editar")
def editar(festa_id: UUID, corpo: EditarFesta):
    with Session() as session:
        travar_festas(session)
        festa = buscar_festa(session, festa_id)
        if estado(festa, agora_utc()) != "agendada" or festa.versao != corpo.versao:
            raise HTTPException(409, "O agendamento mudou ou já começou. Atualize o painel.")
        inicio = em_utc(corpo.inicio_em)
        conferir_janela(session, inicio, festa.id)
        festa.nome, festa.inicio_em = corpo.nome, inicio
        festa.versao += 1
        session.commit()
        return dados_festa(festa, agora_utc())


@router.post("/{festa_id}/encerrar")
def encerrar(festa_id: UUID):
    with Session() as session:
        travar_festas(session)
        festa = buscar_festa(session, festa_id)
        agora = agora_utc()
        if festa.fim_em and not festa.cancelada_em:
            return dados_festa(festa, agora)
        if estado(festa, agora) != "em_andamento":
            raise HTTPException(409, "Somente uma festa em andamento pode ser encerrada.")
        festa.fim_em = agora
        festa.versao += 1
        session.commit()
        return dados_festa(festa, agora)


@router.post("/{festa_id}/cancelar")
def cancelar(festa_id: UUID):
    with Session() as session:
        travar_festas(session)
        festa = buscar_festa(session, festa_id)
        agora = agora_utc()
        if festa.cancelada_em:
            return dados_festa(festa, agora)
        if estado(festa, agora) != "agendada":
            raise HTTPException(409, "Somente um agendamento que ainda não começou pode ser cancelado.")
        festa.cancelada_em = agora
        festa.versao += 1
        session.commit()
        return dados_festa(festa, agora)
