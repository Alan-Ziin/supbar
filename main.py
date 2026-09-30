import fastapi
import uuid
import os
from dotenv import load_dotenv

from sqlalchemy.orm import sessionmaker
from sqlalchemy import create_engine
from models.models import Base, Client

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

fastapi_app = fastapi.FastAPI()

@fastapi_app.post("/clientes")
def criar_cliente():
    my_uuid = str(uuid.uuid4())

    novo_cliente = Client(uuid=my_uuid) # criando um OBJETO PYTHON

    with Session() as session:
        session.add(novo_cliente) # marca o objeto para ser salvo
        session.commit() # grava no banco

    return {"uuid": my_uuid}