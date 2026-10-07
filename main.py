import secrets
import uuid
import os

from dotenv import load_dotenv
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Depends
from fastapi.security import APIKeyHeader

from sqlalchemy.orm import sessionmaker, selectinload
from sqlalchemy.engine import URL
from sqlalchemy import create_engine
from decimal import Decimal

from models.models import Base, Client, Cardapio, NovoItem, ListaPedido, Pedido, ItemPedido

load_dotenv()  # lê o arquivo .env e carrega as variáveis

BAR_API_KEY = os.getenv("BAR_API_KEY")
if not BAR_API_KEY:
    raise RuntimeError("BAR_API_KEY não definida no .env")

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

@app.post("/clientes")
def criar_cliente():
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
def criar_pedido(pedido: ListaPedido):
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

# TODO(seguranca): rota simulada, remover; vira webhook que valida a assinatura do gateway
@app.patch("/pedido/{pedido_id}/pago", dependencies=[Depends(exigir_chave_bar)])
def confirmarPagamento(pedido_id: int):
    with Session() as session:
        procurarPedido = session.query(Pedido).filter_by(id=pedido_id).with_for_update().first()
        if not procurarPedido:
            raise HTTPException(status_code=404, detail="O ID do pedido não existe")
        if procurarPedido.status_pagamento == "pago":
            raise HTTPException(status_code=409, detail="O pedido já está pago")
        
        procurarPedido.status_pagamento = "pago"
        procurarPedido.pago_em = datetime.now(timezone.utc)
        procurarPedido.codigo_retirada = str(uuid.uuid4())
        session.commit()
        
        return {"pedido_id": pedido_id,
                "status_pagamento": procurarPedido.status_pagamento,
                "pago_em": procurarPedido.pago_em}
        
        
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