import secrets
import uuid
import os
import logging
import re

from decimal import Decimal
from dotenv import load_dotenv
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Depends, Request, Body
from fastapi.security import APIKeyHeader
import requests

from pydantic import BaseModel
from sqlalchemy.orm import sessionmaker, selectinload
from sqlalchemy.engine import URL
from sqlalchemy import create_engine
from decimal import Decimal

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from models.models import Base, Client, Cardapio, NovoItem, ListaPedido, Pedido, ItemPedido
from src.webhook import validar_assinatura, ORDER_ID

load_dotenv()  # lê o arquivo .env e carrega as variáveis

BAR_API_KEY = os.getenv("BAR_API_KEY")
if not BAR_API_KEY:
    raise RuntimeError("BAR_API_KEY não definida no .env")

MP_ACCESS_TOKEN = os.getenv("MP_ACCESS_TOKEN")
MP_MODO_TESTE = os.getenv("MP_MODO_TESTE") == "1"
MP_EMAIL_PAGADOR = os.getenv("MP_EMAIL_PAGADOR", "test@testuser.com")
MP_WEBHOOK_SECRET = os.getenv("MP_WEBHOOK_SECRET")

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
Session = sessionmaker(engine)
app = FastAPI()

limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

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

def criar_order_pix(pedido_id: int, total: Decimal) -> dict:
    if not MP_ACCESS_TOKEN:
        raise HTTPException(status_code=503, detail="Pagamento não configurado.")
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
                "X-Idempotency-Key": f"pedido-{pedido_id}",
            },
            timeout=15,
        )
    except requests.RequestException as error:
        logging.getLogger(__name__).warning("Mercado Pago: operacao=criar_order falha_rede=%s", type(error).__name__)
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    if resposta.status_code not in (200, 201):
        registrar_erro_mp(resposta, "criar_order")
        raise HTTPException(status_code=502, detail="Não foi possível gerar o Pix agora.")
    return ler_order(resposta)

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

        # Serializa cliques repetidos e reutiliza a mesma cobrança.
        if pedido.id_pagamento_externo:
            dados = consultar_order(pedido.id_pagamento_externo)
        else:
            dados = criar_order_pix(pedido.id, pedido.total)
            pedido.id_pagamento_externo = dados["id"]
        marcar_pago(pedido, dados)
        session.commit()

    try:
        pagamento = dados["transactions"]["payments"][0]
        metodo = pagamento.get("payment_method", {})
    except (KeyError, IndexError, TypeError, AttributeError):
        logging.getLogger(__name__).warning("Mercado Pago: operacao=extrair_pix estrutura_payments_invalida=True")
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    if not isinstance(metodo, dict):
        logging.getLogger(__name__).warning("Mercado Pago: operacao=extrair_pix payment_method_invalido=True")
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    
    if "qr_code" not in metodo:
        return {"qr_code": None, "status_order": dados.get("status")}
    return {
        "qr_code": metodo["qr_code"],
        "qr_code_base64": metodo.get("qr_code_base64"),
        "ticket_url": metodo.get("ticket_url"),
        "status_order": dados.get("status"),
    }

def consultar_order(order_id: str) -> dict:
    if not MP_ACCESS_TOKEN:
        raise HTTPException(status_code=503, detail="Pagamento não configurado.")
    if not ORDER_ID.fullmatch(order_id):
        raise HTTPException(status_code=422, detail="Identificador de pagamento inválido.")
    try:
        resposta = requests.get(
            f"https://api.mercadopago.com/v1/orders/{order_id}",
            headers={"Authorization": f"Bearer {MP_ACCESS_TOKEN}"},
            timeout=15,
        )
    except requests.RequestException as error:
        logging.getLogger(__name__).warning("Mercado Pago: operacao=consultar_order falha_rede=%s", type(error).__name__)
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    if resposta.status_code != 200:
        registrar_erro_mp(resposta, "consultar_order")
        raise HTTPException(status_code=502, detail="Não foi possível consultar o pagamento agora.")
    return ler_order(resposta)


def registrar_erro_mp(resposta, operacao):
    # Códigos curtos de erro, sem mensagens, corpo, URLs ou valores de credenciais.
    protegidos = {valor for valor in (MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, BAR_API_KEY,
                  os.getenv("DB_PASSWORD")) if valor}
    codigos = []
    try:
        dados = resposta.json()
        objetos = [dados] if isinstance(dados, dict) else dados if isinstance(dados, list) else []
        candidatos = []
        for objeto in objetos:
            if not isinstance(objeto, dict):
                continue
            candidatos.extend(objeto.get(nome) for nome in ("error", "code", "error_code"))
            for nome in ("errors", "cause"):
                lista = objeto.get(nome, [])
                if isinstance(lista, list):
                    for item in lista:
                        if isinstance(item, dict):
                            candidatos.extend(item.get(campo) for campo in ("code", "error_code"))
        codigos = sorted({codigo for codigo in candidatos if isinstance(codigo, str)
                          and codigo not in protegidos
                          and re.fullmatch(r"[a-z][a-z0-9_]{0,47}", codigo)})[:5]
    except ValueError:
        pass
    logging.getLogger(__name__).warning("Mercado Pago: operacao=%s status_http=%s codigos=%s",
                                       operacao, resposta.status_code, ",".join(codigos) or "nao-identificado")


def ler_order(resposta):
    try:
        dados = resposta.json()
    except ValueError:
        logging.getLogger(__name__).warning("Mercado Pago: operacao=ler_order json_invalido=True")
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    if not isinstance(dados, dict) or not isinstance(dados.get("id"), str) or not ORDER_ID.fullmatch(dados["id"]):
        logging.getLogger(__name__).warning("Mercado Pago: operacao=ler_order id_invalido=True")
        raise HTTPException(status_code=502, detail="Resposta de pagamento inválida.")
    return dados


def marcar_pago(pedido, dados):
    """Recebe apenas uma ordem obtida da API autenticada do Mercado Pago."""
    try:
        pago = (
            dados.get("id") == pedido.id_pagamento_externo
            and dados.get("status") == "processed"
            and Decimal(dados["total_amount"]) == pedido.total
            and dados.get("external_reference") == str(pedido.id)
        )
    except (KeyError, TypeError, ArithmeticError, ValueError):
        pago = False
    if pago and pedido.status_pagamento != "pago":
        pedido.status_pagamento = "pago"
        pedido.pago_em = datetime.now(timezone.utc)
        pedido.codigo_retirada = str(uuid.uuid4())

@app.post("/pedido/{pedido_id}/confirmar-pagamento")
@limiter.limit("40/minute")
def confirmar_pagamento_pix(pedido_id: int, corpo: PagarPix, request: Request):
    with Session() as session:
        cliente = session.query(Client).filter_by(uuid=corpo.uuid_client).first()
        pedido = None
        if cliente:
            pedido = session.query(Pedido).filter_by(id=pedido_id, client_id=cliente.id).with_for_update().first()
        if not pedido:
            raise HTTPException(status_code=404, detail="Pedido não encontrado")

        # Recuperação manual: verifica a ordem na API autenticada, como o webhook.
        if pedido.status_pagamento != "pago":
            if not pedido.id_pagamento_externo:
                raise HTTPException(status_code=409, detail="Gere o Pix primeiro.")
            dados = consultar_order(pedido.id_pagamento_externo)
            marcar_pago(pedido, dados)
            session.commit()
        return {"status_pagamento": pedido.status_pagamento}

@app.post("/webhooks/mercadopago")
def receber_webhook(request: Request, notificacao: dict = Body(...)):
    ids = request.query_params.getlist("data.id")
    if len(ids) != 1:
        raise HTTPException(status_code=401, detail="Identificador da notificação ausente ou ambíguo")
    order_id = ids[0]
    try:
        validar_assinatura(request.headers.get("x-signature"),
                          request.headers.get("x-request-id"), order_id, MP_WEBHOOK_SECRET,
                          referencia=request.query_params.get("data.external_reference"))
    except HTTPException as error:
        if error.status_code == 401:
            # Somente metadados não secretos; nunca registrar o corpo ou os headers completos.
            application_id = str(notificacao.get("application_id", ""))
            if not application_id.isascii() or not application_id.isdigit() or len(application_id) > 20:
                application_id = "ausente-ou-invalido"
            corpo = notificacao.get("data")
            id_corpo_igual = isinstance(corpo, dict) and str(corpo.get("id", "")) == order_id
            live_mode = notificacao.get("live_mode")
            if not isinstance(live_mode, bool):
                live_mode = None
            logging.getLogger(__name__).warning(
                "Webhook origem: application_id=%s live_mode=%s id_corpo_igual=%s request_id_headers=%s signature_headers=%s",
                application_id, live_mode, id_corpo_igual,
                len(request.headers.getlist("x-request-id")), len(request.headers.getlist("x-signature")))
        raise
    if notificacao.get("type") != "order":
        return {"received": True, "ignored": True}
    dados_evento = notificacao.get("data")
    if not isinstance(dados_evento, dict) or str(dados_evento.get("id", "")) != order_id:
        raise HTTPException(status_code=400, detail="Identificador divergente")

    # O corpo do webhook nunca determina status, valor ou referência do pagamento.
    dados = consultar_order(order_id)
    referencia = dados.get("external_reference", "")
    if not isinstance(referencia, str) or not referencia.isascii() or not referencia.isdigit() or len(referencia) > 10:
        return {"received": True, "ignored": True}
    with Session() as session:
        # A criação do Pix segura a mesma trava até gravar o ID externo.
        pedido = session.query(Pedido).filter_by(id=int(referencia)).with_for_update().first()
        if not pedido:
            return {"received": True, "ignored": True}
        if pedido.id_pagamento_externo is None:
            raise HTTPException(status_code=503, detail="Ordem ainda não registrada; tente novamente")
        if pedido.id_pagamento_externo != order_id:
            return {"received": True, "ignored": True}
        marcar_pago(pedido, dados)
        session.commit()
    return {"received": True}
