from fastapi import APIRouter, Depends
from seguranca import exigir_chave_bar

router = APIRouter(dependencies=[Depends(exigir_chave_bar)])