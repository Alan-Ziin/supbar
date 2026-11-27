import asyncio
import os
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from src.config import FRONTEND_URL, PRODUCAO
from src.database import inicializar_banco
from src.limites import limiter
from src.routers.bar import router as bar_router
from src.routers.cliente import router as cliente_router
from src.routers.webhook import router as webhook_router
from src.routers.dono import router as dono_router
from src.routers.bartenders import router as bartenders_router
from src.routers.checkout import router as checkout_router
from src.routers.retiradas import router as retiradas_router
from src.routers.imagens import router as imagens_router
from src.routers.estoque import router as estoque_router
from src.routers.sessoes_dono import router as sessoes_dono_router
from src.routers.festas import router as festas_router
from src.services.conciliacao_estoque import executar_periodicamente

inicializar_banco()


@asynccontextmanager
async def lifespan(app):
    tarefa = None
    if os.getenv("ESTOQUE_RECONCILIACAO_ATIVA", "1") == "1":
        tarefa = asyncio.create_task(executar_periodicamente())
    try:
        yield
    finally:
        if tarefa:
            tarefa.cancel()
            with suppress(asyncio.CancelledError):
                await tarefa


app = FastAPI(
    lifespan=lifespan,
    docs_url=None if PRODUCAO else "/docs",
    redoc_url=None if PRODUCAO else "/redoc",
    openapi_url=None if PRODUCAO else "/openapi.json",
)

app.state.limiter = limiter
app.add_exception_handler(
    RateLimitExceeded,
    _rate_limit_exceeded_handler,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    FRONTEND_URL,
    "https://supbar-festa.calmhake10.chatgpt.site",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-API-Key", "Authorization"],
)

app.include_router(bar_router)
app.include_router(cliente_router)
app.include_router(webhook_router)
app.include_router(dono_router)
app.include_router(festas_router)
app.include_router(bartenders_router)
app.include_router(checkout_router)
app.include_router(retiradas_router)
app.include_router(imagens_router)
app.include_router(estoque_router)
app.include_router(sessoes_dono_router)
