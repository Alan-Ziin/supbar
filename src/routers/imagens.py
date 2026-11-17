from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.requests import ClientDisconnect

from src.limites import limiter
from src.seguranca import exigir_chave_dono
from src.services.imagens import MAX_ARQUIVO, enviar_foto, processar_exclusoes, remover_foto

router = APIRouter(prefix="/dono", dependencies=[Depends(exigir_chave_dono)])
MAX_CORPO = MAX_ARQUIVO + 64 * 1024


async def ler_formulario_limitado(request):
    if not request.headers.get("content-type", "").lower().startswith("multipart/form-data;"):
        raise HTTPException(415, "Envie a foto como formulário multipart.")
    tamanho = request.headers.get("content-length")
    if tamanho:
        try:
            if int(tamanho) > MAX_CORPO:
                raise HTTPException(413, "A foto deve ter no máximo 5 MB.")
        except ValueError:
            raise HTTPException(400, "Tamanho de arquivo inválido.")
    corpo = bytearray()
    try:
        async for parte in request.stream():
            if len(corpo) + len(parte) > MAX_CORPO:
                raise HTTPException(413, "A foto deve ter no máximo 5 MB.")
            corpo.extend(parte)
    except ClientDisconnect:
        raise HTTPException(400, "O envio da foto foi interrompido.")

    async def receber():
        return {"type": "http.request", "body": bytes(corpo), "more_body": False}

    return Request(request.scope, receive=receber)


@router.post("/cardapio/{item_id}/imagem")
@limiter.limit("10/minute")
async def adicionar_imagem(item_id: int, request: Request, response: Response, background_tasks: BackgroundTasks):
    limitado = await ler_formulario_limitado(request)
    try:
        async with limitado.form(max_files=1, max_fields=1, max_part_size=MAX_ARQUIVO) as formulario:
            campos = formulario.multi_items()
            arquivo, atual = formulario.get("arquivo"), formulario.get("imagem_atual")
            if (len(campos) != 2 or {chave for chave, _ in campos} != {"arquivo", "imagem_atual"}
                    or not isinstance(arquivo, UploadFile) or not isinstance(atual, str) or len(atual) > 1024):
                raise HTTPException(422, "Envie uma foto e a referência da imagem atual.")
            dados = await arquivo.read(MAX_ARQUIVO + 1)
            resultado = await run_in_threadpool(enviar_foto, item_id, dados, arquivo.content_type, atual)
    except HTTPException:
        raise
    except (ValueError, AssertionError):
        raise HTTPException(400, "Não foi possível ler o envio. Selecione a foto novamente.")
    response.headers["Cache-Control"] = "no-store"
    background_tasks.add_task(processar_exclusoes)
    return resultado


class RemoverImagem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    imagem_atual: str = Field(max_length=1024)


@router.post("/cardapio/{item_id}/imagem/remover")
@limiter.limit("20/minute")
def excluir_imagem(item_id: int, corpo: RemoverImagem, request: Request, response: Response, background_tasks: BackgroundTasks):
    resultado = remover_foto(item_id, corpo.imagem_atual)
    response.headers["Cache-Control"] = "no-store"
    background_tasks.add_task(processar_exclusoes)
    return resultado


@router.post("/imagens/limpar-pendentes")
@limiter.limit("5/minute")
def limpar_pendentes(request: Request, response: Response, background_tasks: BackgroundTasks):
    response.headers["Cache-Control"] = "no-store"
    background_tasks.add_task(processar_exclusoes)
    return {"ok": True}
