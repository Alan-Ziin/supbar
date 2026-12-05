import hashlib

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)


def chave_cliente(request: Request):
    # Conta por cliente, mesmo se ele mudar de IP. O hash evita expor o UUID nos logs.
    uuid_cliente = request.state.uuid_cliente
    return "cliente:" + hashlib.sha256(uuid_cliente.encode("utf-8")).hexdigest()
