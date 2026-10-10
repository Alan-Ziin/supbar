import secrets
import uuid
import os
import hashlib
import hmac

from decimal import Decimal
from dotenv import load_dotenv
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.security import APIKeyHeader
from fastapi.middleware.cors import CORSMiddleware
import requests

from pydantic import BaseModel
from sqlalchemy.orm import sessionmaker, selectinload
from sqlalchemy.engine import URL
from sqlalchemy import create_engine, text
from decimal import Decimal

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from starlette.concurrency import run_in_threadpool

from models.models import Base, Client, Cardapio, NovoItem, ListaPedido, Pedido, ItemPedido

load_dotenv()  # lê o arquivo .env e carrega as variáveis

MP_WEBHOOK_SECRET = os.getenv("MP_WEBHOOK_SECRET")
BAR_API_KEY = os.getenv("BAR_API_KEY")
if not BAR_API_KEY:
    raise RuntimeError("BAR_API_KEY não definida no .env")

MP_ACCESS_TOKEN = os.getenv("MP_ACCESS_TOKEN")
MP_MODO_TESTE = os.getenv("MP_MODO_TESTE") == "1"
MP_EMAIL_PAGADOR = os.getenv("MP_EMAIL_PAGADOR", "test@testuser.com")

cabecalho_chave = APIKeyHeader(name="X-API-Key")

def exigir_chave_bar(chave: str = Depends(cabecalho_chave)):
    if not secrets.compare_digest(chave.encode(), BAR_API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Chave inválida")

DB_USER = os.getenv("DB_USER")
DB_PASSWORD = os.getenv("DB_PASSWORD")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

url_banco = URL.create(
    "postgresql+psycopg2",
    username=DB_USER,
    password=DB_PASSWORD,
    host=DB_HOST,
    port=int(DB_PORT),
    database=DB_NAME,
    query={"client_encoding": "utf8"},
)
engine = create_engine(url_banco, connect_args={"options": "-c timezone=utc"})

Base.metadata.create_all(engine)
# create_all não adiciona colunas em tabelas existentes. Preserva os dados antigos.
with engine.begin() as conexao:
    conexao.execute(text("ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS chave_idempotencia_pix VARCHAR(50)"))
Session = sessionmaker(engine)

producao = os.getenv("APP_ENV") == "production"

app = FastAPI(
    docs_url=None if producao else "/docs",
    redoc_url=None if producao else "/redoc",
    openapi_url=None if producao else "/openapi.json",
)

limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ["FRONTEND_URL"]],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-API-Key"],
)

@app.post("/clientes")
@limiter.limit("20/minute")
def criar_cliente(request: Request):
    my_uuid = str(uuid.uuid4())

    novo_cliente = Client(uuid=my_uuid)

    with Session() as session:
        session.add(novo_cliente) # marca o objeto para ser salvo
        session.commit() # grava no banco

    return {"uuid": my_uuid}

@app.get("/clientes/{uuid_client}")
def consultar_uuid(uuid_client):

    with Session() as session:
        my_uuid = session.query(Client).filter_by(uuid=uuid_client).first()
        if(my_uuid):
            return {"client.uuid": uuid_client}
        else:
            raise HTTPException(status_code=404, detail="UUID não encontrado")

@app.post("/cardapio", dependencies=[Depends(exigir_chave_bar)])
def criar_item(item: NovoItem):
    novo_item = Cardapio(
                        nome=item.nome,
                        preco=item.preco,
                        tipo=item.tipo,
                        disponivel=item.disponivel
                        )

    with Session() as session:
        session.add(novo_item)
        session.commit()
        return {"id": novo_item.id}

@app.post("/pedido")
@limiter.limit("20/minute")
def criar_pedido(pedido: ListaPedido, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=pedido.uuid_client).first()
        if not cliente:
            raise HTTPException(status_code=404, detail="UUID não encontrado")

        total = Decimal("0")
        cardapio_por_id = {}
        for item in pedido.itens:
            item_existe = session.get(Cardapio, item.item_id)
            if not item_existe:
                raise HTTPException(status_code=404, detail="O item não existe")
            elif not item_existe.disponivel:
                raise HTTPException(status_code=422, detail=f"O item {item_existe.nome} não está disponivel")
            cardapio_por_id[item.item_id] = item_existe
            total += item_existe.preco * item.quantidade

        novo_pedido = Pedido(
            client_id=cliente.id,
            status="criado",
            status_pagamento="aguardando_pagamento",
            created_at=datetime.now(timezone.utc),
            total=total,
        )
        session.add(novo_pedido)
        session.flush()

        for item in pedido.itens:
            produto = cardapio_por_id[item.item_id]
            session.add(ItemPedido(
                pedido_id=novo_pedido.id,
                item_cardapio=item.item_id,
                quantidade=item.quantidade,
                preco_unitario=produto.preco,
            ))

        session.commit()
        return {"pedido_id": novo_pedido.id, "total": str(total)}
        
@app.get("/pedidos", dependencies=[Depends(exigir_chave_bar)])
def consultarPedidos():
    with Session() as session:
        procurarPedidosPagos = session.query(Pedido).filter_by(status_pagamento="pago").order_by(Pedido.pago_em).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).all()
        
        resultado = []
        for p in procurarPedidosPagos:
            itens = []
            for linha in p.itens:
                itens.append({"nome": linha.produto.nome,"quantidade": linha.quantidade})
            resultado.append({"id": p.id,"pago_em": p.pago_em ,"itens": itens})

        return resultado
    
@app.get("/cardapio")
def consultarCardapio():
    with Session() as session:
        consulta = session.query(Cardapio).filter_by(disponivel=True).all()
        
        results = []
        
        for c in consulta:
            results.append({"id": c.id,
                            "nome": c.nome,
                            "tipo": c.tipo,
                            "preco": c.preco,
                            "preco_formatado": f"R$ {c.preco:.2f}".replace(".", ",")})
            
        return results
    
def prioridade_pedido(p):
    if p.status == "retirado":
        return 4
    if p.status_pagamento == "pago":
        return 1
    if p.status_pagamento == "aguardando_pagamento":
        return 2
    return 3
    
@app.get("/clientes/{uuid_client}/pedidos")
def existe_pedidos(uuid_client: str):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=uuid_client).first()
        if not cliente:
            raise HTTPException (status_code=404, detail="O UUID não existe no BD")
        
        pedidos = session.query(Pedido).filter_by(client_id=cliente.id).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).order_by(Pedido.created_at).all()
        
        pedidos = sorted(pedidos, key=prioridade_pedido)

        resultados = []
        for p in pedidos:
            itens = []
            for i in p.itens:
                itens.append({"nome": i.produto.nome, "quantidade": i.quantidade, "preco_unitario": i.preco_unitario})
            codigo = p.codigo_retirada if (p.status != "retirado" and p.status_pagamento == "pago") else None
            resultados.append({"id": p.id, "status": p.status, "status_pagamento": p.status_pagamento, "total": p.total, "itens": itens, "codigo_retirada": codigo})
        return resultados

@app.get("/retirada/{codigo}", dependencies=[Depends(exigir_chave_bar)])
def scanear_codigo(codigo: str):
    with Session() as session:
        pedido = session.query(Pedido).filter_by(codigo_retirada=codigo).options(
            selectinload(Pedido.itens).selectinload(ItemPedido.produto)).first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Falha de autenticação. Não é um QRCODE válido.")
        if pedido.status == "retirado":
            raise HTTPException(status_code=409, detail="O pedido já foi retirado")
        itens = []
        for i in pedido.itens:
            itens.append({"nome": i.produto.nome, "quantidade": i.quantidade})
        return {"id": pedido.id, "status": pedido.status, "itens": itens}

@app.post("/retirada/{codigo}", dependencies=[Depends(exigir_chave_bar)])
def confirmar_retirada(codigo: str):
    with Session() as session:
        pedido = session.query(Pedido).filter_by(codigo_retirada=codigo).with_for_update().first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Falha de autenticação. Não é um QRCODE válido.")
        if pedido.status == "retirado":
            raise HTTPException(status_code=409, detail="O pedido já foi retirado")

        pedido.status = "retirado"
        pedido.retirado_em = datetime.now(timezone.utc)
        session.commit()

        return {"id":pedido.id,"status": pedido.status}
    
@app.get("/bar/verificar", dependencies=[Depends(exigir_chave_bar)])
def verificar_chave():
    return {"ok": True}

class ChavePixInconsistente(Exception):
    pass


def criar_order_pix(pedido_id: int, total: Decimal, chave_idempotencia: str) -> dict:
    valor = f"{total:.2f}"
    corpo = {
        "type": "online",
        "total_amount": valor,
        "external_reference": str(pedido_id),
        "processing_mode": "automatic",
        "transactions": {
            "payments": [{
                "amount": valor,
                "payment_method": {"id": "pix", "type": "bank_transfer"},
                "expiration_time": "PT30M",
            }]
        },
        "payer": {"email": MP_EMAIL_PAGADOR},
    }
    if MP_MODO_TESTE:
        corpo["payer"]["first_name"] = "APRO"

    try:
        resposta = requests.post(
            "https://api.mercadopago.com/v1/orders",
            json=corpo,
            headers={
                "Authorization": f"Bearer {MP_ACCESS_TOKEN}",
                "X-Idempotency-Key": chave_idempotencia,
            },
            timeout=15,
        )
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    if resposta.status_code not in (200, 201):
        if resposta.status_code == 409:
            try:
                erro = resposta.json()
            except ValueError:
                erro = {}
            erros = erro.get("errors", []) if isinstance(erro, dict) else []
            if isinstance(erros, list) and any(isinstance(item, dict) and
                    item.get("code") == "order_inconsistent_state" for item in erros):
                raise ChavePixInconsistente
        print("Erro Mercado Pago:", resposta.status_code)
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    return resposta.json()

class PagarPix(BaseModel):
    uuid_client: str

@app.post("/pedido/{pedido_id}/pix")
@limiter.limit("20/minute")
def gerar_pix(pedido_id: int, corpo: PagarPix, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=corpo.uuid_client).first()
        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id).with_for_update().first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Pedido não encontrado")

        if pedido.status_pagamento == "pago":
            raise HTTPException(status_code=409, detail="O pedido já foi pago.")
        if pedido.total is None:
            raise HTTPException(status_code=422, detail="O pedido não tem valor total.")

        chave_antiga = f"pedido-{pedido.id}"
        if not pedido.id_pagamento_externo and not pedido.chave_idempotencia_pix:
            # Pedidos anteriores à migração mantêm a chave usada originalmente.
            pedido.chave_idempotencia_pix = chave_antiga
            session.commit()
            session.refresh(pedido, with_for_update=True)

        for tentativa in range(2):
            if pedido.status_pagamento == "pago":
                raise HTTPException(status_code=409, detail="O pedido já foi pago.")
            if pedido.id_pagamento_externo:
                dados = consultar_order(pedido.id_pagamento_externo)
                break
            try:
                dados = criar_order_pix(pedido.id, pedido.total, pedido.chave_idempotencia_pix)
            except ChavePixInconsistente:
                # Troca a chave antiga somente quando o MP pede explicitamente.
                if tentativa != 0 or pedido.chave_idempotencia_pix != chave_antiga:
                    print("Erro Mercado Pago: 409 order_inconsistent_state")
                    raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
                pedido.chave_idempotencia_pix = str(uuid.uuid4())
                # Salva ANTES da chamada externa, inclusive se ela der timeout.
                session.commit()
                session.refresh(pedido, with_for_update=True)
                continue
            pedido.id_pagamento_externo = dados["id"]
            break
        session.commit()

    pagamento = dados["transactions"]["payments"][0]
    metodo = pagamento.get("payment_method", {})
    
    if "qr_code" not in metodo:
        return {"qr_code": None, "status_order": dados.get("status")}
    return {
        "qr_code": metodo["qr_code"],
        "qr_code_base64": metodo.get("qr_code_base64"),
        "ticket_url": metodo.get("ticket_url"),
        "status_order": dados.get("status"),
    }

def consultar_order(order_id: str) -> dict:
    resposta = requests.get(
        f"https://api.mercadopago.com/v1/orders/{order_id}",
        headers={"Authorization": f"Bearer {MP_ACCESS_TOKEN}"},
        timeout=15,
    )
    if resposta.status_code != 200:
        print("Erro Mercado Pago:", resposta.status_code)  # só o status, o corpo fica de fora
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    return resposta.json()

def atualizar_pedido_por_webhook(order_id: str):
    # Ignora orders que não pertencem a um pedido do SUPBAR.
    with Session() as session:
        pedido = session.query(Pedido).filter_by(
            id_pagamento_externo=order_id
        ).first()

        if not pedido:
            return

        pedido_id = pedido.id

    # Consulta o Mercado Pago, sem confiar no status enviado no webhook.
    dados = consultar_order(order_id)

    if (
        dados.get("id") != order_id
        or dados.get("external_reference") != str(pedido_id)
        or dados.get("status") != "processed"
        or dados.get("status_detail") != "accredited"
    ):
        return

    try:
        valor = Decimal(str(dados.get("total_amount")))
    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Valor inválido na resposta do Mercado Pago",
        )

    if not valor.is_finite():
        raise HTTPException(
            status_code=502,
            detail="Valor inválido na resposta do Mercado Pago",
        )

    with Session() as session:
        pedido = session.query(Pedido).filter_by(
            id=pedido_id,
            id_pagamento_externo=order_id,
        ).with_for_update().first()

        if not pedido:
            return

        if valor != pedido.total:
            raise HTTPException(
                status_code=502,
                detail="Valor do pagamento diferente do pedido",
            )

        if pedido.status_pagamento == "pago":
            print("Webhook: pedido já estava pago", pedido.id)
            return

        pedido.status_pagamento = "pago"
        pedido.pago_em = datetime.now(timezone.utc)
        pedido.codigo_retirada = str(uuid.uuid4())
        session.commit()

        print("Webhook: pedido marcado como pago", pedido.id)
        

@app.post("/pedido/{pedido_id}/confirmar-pagamento")
@limiter.limit("40/minute")
def confirmar_pagamento_pix(pedido_id: int, corpo: PagarPix, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=corpo.uuid_client).first()
        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id).first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Pedido não encontrado")

        if pedido.status_pagamento == "pago":
            return {"status_pagamento": "pago"}
        if pedido.id_pagamento_externo is None:
            raise HTTPException(status_code=409, detail="Gere o Pix primeiro.")

        id_pedido = pedido.id
        total = pedido.total
        id_order = pedido.id_pagamento_externo

    dados = consultar_order(id_order)
    print("status MP:", dados.get("status"), dados.get("status_detail"))  # temporário

    pago = (
        dados.get("status") == "processed"
        and Decimal(dados["total_amount"]) == total
        and dados.get("external_reference") == str(id_pedido)
    )
    if not pago:
        return {"status_pagamento": "aguardando_pagamento"}

    with Session() as session:
        pedido = session.query(Pedido).filter_by(id=id_pedido).with_for_update().first()
        if pedido.status_pagamento != "pago":
            pedido.status_pagamento = "pago"
            pedido.pago_em = datetime.now(timezone.utc)
            pedido.codigo_retirada = str(uuid.uuid4())
            session.commit()

    return {"status_pagamento": "pago"}

@app.post("/webhooks/mercadopago")
async def receber_webhook(request: Request):
    if not MP_WEBHOOK_SECRET:
        raise HTTPException(
            status_code=503,
            detail="Webhook não configurado",
        )

    assinatura = request.headers.get("x-signature", "")
    requisicao_id = request.headers.get("x-request-id")
    data_id = request.query_params.get("data.id")

    partes = {}
    for parte in assinatura.split(","):
        chave, separador, valor = parte.strip().partition("=")
        if separador:
            partes[chave] = valor.strip()

    ts = partes.get("ts")
    recebido = partes.get("v1")

    if not all((requisicao_id, data_id, ts, recebido)):
        print(
                "Webhook: campos presentes",
                {
                    "request_id": bool(requisicao_id),
                    "data_id": bool(data_id),
                    "ts": bool(ts),
                    "v1": bool(recebido),
                })
        raise HTTPException(
            status_code=401,
            detail="Assinatura ausente ou incompleta",
        )

    if (
        not ts.isascii()
        or not ts.isdigit()
        or len(recebido) != 64
        or any(c not in "0123456789abcdefABCDEF" for c in recebido)
    ):
        print("Webhook: formato de assinatura inválido")
        raise HTTPException(
            status_code=401,
            detail="Formato de assinatura inválido",
        )

    mensagem = (
        f"id:{data_id.lower()};"
        f"request-id:{requisicao_id};"
        f"ts:{ts};"
    )

    esperado = hmac.new(
        MP_WEBHOOK_SECRET.encode("utf-8"),
        mensagem.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(esperado, recebido.lower()):
        print("Webhook: assinatura não confere")
        raise HTTPException(
            status_code=401,
            detail="Assinatura inválida",
        )

    print("Webhook Mercado Pago: assinatura validada")

    await run_in_threadpool(atualizar_pedido_por_webhook, data_id)

    return {"received": True}
