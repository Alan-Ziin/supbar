from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import sessionmaker

from models.models import Base
from src.config import (
    DB_HOST,
    DB_NAME,
    DB_PASSWORD,
    DB_PORT,
    DB_USER,
)

url_banco = URL.create(
    "postgresql+psycopg2",
    username=DB_USER,
    password=DB_PASSWORD,
    host=DB_HOST,
    port=int(DB_PORT),
    database=DB_NAME,
    query={"client_encoding": "utf8"},
)

engine = create_engine(
    url_banco,
    connect_args={"options": "-c timezone=utc"},
)

Session = sessionmaker(engine)


def inicializar_banco():
    Base.metadata.create_all(engine)

    with engine.begin() as conexao:
        conexao.execute(
            text(
                "ALTER TABLE pedidos "
                "ADD COLUMN IF NOT EXISTS "
                "chave_idempotencia_pix VARCHAR(50)"
            )
        )

        conexao.execute(
            text(
                "ALTER TABLE cardapio "
                "ADD COLUMN IF NOT EXISTS "
                "excluido BOOLEAN NOT NULL DEFAULT FALSE"
            )
        )

        conexao.execute(
            text(
                "ALTER TABLE cardapio "
                "ADD COLUMN IF NOT EXISTS imagem_url VARCHAR(1024), "
                "ADD COLUMN IF NOT EXISTS imagem_public_id VARCHAR(255)"
            )
        )

        conexao.execute(
            text(
                "ALTER TABLE tentativas_pagamento "
                "ADD COLUMN IF NOT EXISTS pagador_email VARCHAR(254), "
                "ADD COLUMN IF NOT EXISTS pagador_documento_tipo VARCHAR(4), "
                "ADD COLUMN IF NOT EXISTS pagador_documento VARCHAR(14)"
            )
        )
