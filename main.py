from datetime import datetime
import uuid
import os
from dotenv import load_dotenv

from fastapi import FastAPI, HTTPException
from sqlalchemy.orm import sessionmaker
from sqlalchemy import create_engine
from sqlalchemy.future import select
from models.models import Base, Client, Cardapio, NovoItem, ListaPedido, Pedido, ItemPedido

load_dotenv()  # lê o arquivo .env e carrega as variáveis

DB_USER = os.getenv("DB_USER")
DB_PASSWORD = os.getenv("DB_PASSWORD")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

engine = create_engine(
    f"postgresql+psycopg2://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}?client_encoding=utf8"
)

Session = sessionmaker(engine)

app = FastAPI()

@app.post("/clientes")
def criar_cliente():
    my_uuid = str(uuid.uuid4())

    novo_cliente = Client(uuid=my_uuid) # criando um OBJETO PYTHON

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

@app.post("/cardapio")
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
        
        for item in pedido.itens:
            item_existe = session.get(Cardapio, item.item_id)
            if not item_existe:
                raise HTTPException(status_code=404, detail=f"O item não existe")
            elif not item_existe.disponivel:
                raise HTTPException(status_code=422, detail=f"O item {item_existe.nome} não está disponivel")
        
        novo_pedido = Pedido(client_id=cliente.id,status="criado",status_pagamento="aguardando_pagamento",created_at=datetime.now())
        session.add(novo_pedido)
        session.flush()
        for item in pedido.itens:
            itemLista = ItemPedido(pedido_id=novo_pedido.id, item_cardapio=item.item_id, quantidade=item.quantidade)   
            session.add(itemLista)
        
        session.commit()
        return {"pedido_id": novo_pedido.id} 