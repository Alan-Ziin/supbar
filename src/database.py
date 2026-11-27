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
    with engine.begin() as conexao:
        # Serializa a atualização quando vários processos iniciam juntos.
        conexao.execute(text("SELECT pg_advisory_xact_lock(1937072723)"))
        Base.metadata.create_all(conexao)
        conexao.execute(text("CREATE INDEX IF NOT EXISTS ix_pedidos_dashboard_pago "
                            "ON pedidos (pago_em) WHERE status_pagamento = 'pago'"))
        conexao.execute(text("ALTER TABLE cardapio ADD COLUMN IF NOT EXISTS estoque_quantidade INTEGER, "
                            "ADD COLUMN IF NOT EXISTS estoque_reservado INTEGER NOT NULL DEFAULT 0, "
                            "ADD COLUMN IF NOT EXISTS estoque_versao INTEGER NOT NULL DEFAULT 0"))
        conexao.execute(text("ALTER TABLE tentativas_pagamento ADD COLUMN IF NOT EXISTS estoque_reserva JSON, "
                            "ADD COLUMN IF NOT EXISTS estoque_estado VARCHAR(20), "
                            "ADD COLUMN IF NOT EXISTS estoque_revisado_em TIMESTAMPTZ, "
                            "ADD COLUMN IF NOT EXISTS pix_limite_em TIMESTAMPTZ"))
        conexao.execute(text("""DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_estoque_reservado' AND conrelid='cardapio'::regclass) THEN
                ALTER TABLE cardapio ADD CONSTRAINT ck_estoque_reservado CHECK (estoque_reservado >= 0);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_estoque_saldo' AND conrelid='cardapio'::regclass) THEN
                ALTER TABLE cardapio ADD CONSTRAINT ck_estoque_saldo CHECK (estoque_quantidade IS NULL OR estoque_quantidade >= estoque_reservado);
            END IF;
        END $$"""))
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
