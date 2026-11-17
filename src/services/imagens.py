"""Fotos de produtos: validação local, upload assinado e limpeza persistente."""
import io
import logging
import re
import uuid
import warnings
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import cloudinary.uploader
from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.exc import SQLAlchemyError

from models.models import Cardapio, ImagemParaExcluir
from src import config
from src.database import Session

MAX_ARQUIVO = 5 * 1024 * 1024
MAX_PIXELS = 20_000_000
FORMATOS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
ID_GERENCIADO = re.compile(r"^supbar/produtos/[1-9][0-9]*/[0-9a-f]{32}$")
logger = logging.getLogger(__name__)


def credenciais():
    valores = (config.CLOUDINARY_CLOUD_NAME, config.CLOUDINARY_API_KEY, config.CLOUDINARY_API_SECRET)
    if not all(valores) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", valores[0]):
        raise HTTPException(503, "O envio de fotos ainda não está configurado.")
    return dict(cloud_name=valores[0], api_key=valores[1], api_secret=valores[2], timeout=20)


def preparar_imagem(dados, content_type):
    if len(dados) > MAX_ARQUIVO:
        raise HTTPException(413, "A foto deve ter no máximo 5 MB.")
    if content_type not in FORMATOS:
        raise HTTPException(415, "Use uma foto JPEG, PNG ou WebP.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(dados)) as original:
                if original.format != FORMATOS[content_type]:
                    raise HTTPException(415, "O conteúdo do arquivo não corresponde ao formato da foto.")
                if original.width * original.height > MAX_PIXELS or max(original.size) > 8192:
                    raise HTTPException(413, "A resolução da foto é muito grande. Use até 20 megapixels.")
                if getattr(original, "n_frames", 1) != 1:
                    raise HTTPException(415, "Use uma foto estática, sem animação.")
                original.load()
                imagem = ImageOps.exif_transpose(original)
                imagem = imagem.convert("RGBA" if "A" in imagem.getbands() or "transparency" in imagem.info else "RGB")
                imagem.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
                saida = io.BytesIO()
                # Não repassa EXIF (inclusive localização), comentários ou nomes de arquivo.
                imagem.save(saida, format="WEBP", quality=85, method=4)
                return saida.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombWarning, Image.DecompressionBombError):
        raise HTTPException(422, "Não foi possível ler a foto. Escolha outro arquivo JPEG, PNG ou WebP.")


def enfileirar_exclusao(session, public_id, imagem_url, executar_apos=None):
    if not public_id or not ID_GERENCIADO.fullmatch(public_id):
        return
    url = urlparse(imagem_url or "")
    partes = url.path.split("/")
    if url.scheme != "https" or url.netloc != "res.cloudinary.com" or len(partes) < 4:
        return
    chave = (partes[1], public_id)
    if not session.get(ImagemParaExcluir, chave):
        session.add(ImagemParaExcluir(cloud_name=chave[0], public_id=public_id,
            executar_apos=executar_apos or datetime.now(timezone.utc)))


def _produto(session, item_id, imagem_atual):
    produto = session.query(Cardapio).filter_by(id=item_id, excluido=False).with_for_update().first()
    if not produto:
        raise HTTPException(404, "Produto não encontrado")
    if (produto.imagem_url or "") != imagem_atual:
        raise HTTPException(409, "A foto mudou em outra aba. Atualize a lista antes de continuar.")
    return produto


def _dados(produto):
    return {"id": produto.id, "nome": produto.nome, "preco": str(produto.preco),
            "tipo": produto.tipo, "disponivel": produto.disponivel, "imagem_url": produto.imagem_url}


def enviar_foto(item_id, dados, content_type, imagem_atual):
    acesso = credenciais()
    imagem = preparar_imagem(dados, content_type)
    try:
        with Session() as session:
            produto = _produto(session, item_id, imagem_atual)
            public_id = f"supbar/produtos/{item_id}/{uuid.uuid4().hex}"
            # Reserva limpeza ANTES do upload: até um timeout pode ter criado o
            # arquivo no provedor. A carência evita disputar com o envio em curso.
            with Session() as reserva:
                reserva.add(ImagemParaExcluir(cloud_name=acesso["cloud_name"], public_id=public_id,
                    executar_apos=datetime.now(timezone.utc) + timedelta(minutes=15)))
                reserva.commit()
            try:
                resultado = cloudinary.uploader.upload(io.BytesIO(imagem),
                    **acesso, public_id=public_id, resource_type="image", type="upload",
                    overwrite=False, format="webp")
            except Exception:
                # Não registrar a exceção: mensagens do SDK podem conter credenciais.
                raise HTTPException(502, "Não foi possível enviar a foto agora. A foto anterior foi preservada.")
            url = resultado.get("secure_url") if isinstance(resultado, dict) else None
            parsed = urlparse(url) if isinstance(url, str) else None
            if (not parsed or parsed.scheme != "https" or parsed.netloc != "res.cloudinary.com"
                    or not parsed.path.startswith(f'/{acesso["cloud_name"]}/image/upload/')
                    or resultado.get("public_id") != public_id or resultado.get("resource_type") != "image"):
                raise HTTPException(502, "Não foi possível conferir a foto enviada. A foto anterior foi preservada.")
            enfileirar_exclusao(session, produto.imagem_public_id, produto.imagem_url)
            produto.imagem_public_id, produto.imagem_url = public_id, url
            session.query(ImagemParaExcluir).filter_by(cloud_name=acesso["cloud_name"], public_id=public_id).delete()
            session.commit()
            return _dados(produto)
    except SQLAlchemyError:
        raise HTTPException(503, "Não foi possível confirmar a alteração. Atualize a lista para conferir a foto atual.")


def remover_foto(item_id, imagem_atual):
    try:
        with Session() as session:
            produto = _produto(session, item_id, imagem_atual)
            enfileirar_exclusao(session, produto.imagem_public_id, produto.imagem_url)
            produto.imagem_url, produto.imagem_public_id = None, None
            session.commit()
            return _dados(produto)
    except SQLAlchemyError:
        raise HTTPException(503, "Não foi possível confirmar a remoção. Atualize a lista para conferir a foto atual.")


def processar_exclusoes(limite=3):
    """Executado depois da resposta e repetível sem remover a foto atual."""
    if not all((config.CLOUDINARY_CLOUD_NAME, config.CLOUDINARY_API_KEY, config.CLOUDINARY_API_SECRET)):
        return
    try:
        with Session() as session:
            pendentes = session.query(ImagemParaExcluir).filter(
                ImagemParaExcluir.cloud_name == config.CLOUDINARY_CLOUD_NAME,
                ImagemParaExcluir.executar_apos <= datetime.now(timezone.utc),
            ).order_by(ImagemParaExcluir.executar_apos).with_for_update(skip_locked=True).limit(limite).all()
            for tarefa in pendentes:
                if session.query(Cardapio.id).filter_by(imagem_public_id=tarefa.public_id).first():
                    # Uma confirmação pode ter chegado apesar de timeout no banco.
                    session.delete(tarefa)
                    continue
                if not ID_GERENCIADO.fullmatch(tarefa.public_id):
                    continue
                try:
                    resposta = cloudinary.uploader.destroy(tarefa.public_id,
                        **credenciais(), resource_type="image", type="upload", invalidate=True)
                    if resposta.get("result") in {"ok", "not found"}:
                        session.delete(tarefa)
                    else:
                        tarefa.executar_apos = datetime.now(timezone.utc) + timedelta(minutes=5)
                except Exception:
                    tarefa.executar_apos = datetime.now(timezone.utc) + timedelta(minutes=5)
                    logger.warning("Limpeza de foto pendente; será tentada novamente.")
            session.commit()
    except SQLAlchemyError:
        logger.warning("Não foi possível processar a fila de fotos; registros foram preservados.")
