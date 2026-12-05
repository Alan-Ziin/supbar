"""Inicialização do registro de envio no PostgreSQL descartável, porta 55447.

CHECKOUT_MIGRACAO_TEST_POSTGRES=1 habilita estes testes em ambiente isolado.
Não usa credenciais reais nem conecta o Mercado Pago.
"""
import importlib
import os
import unittest
import uuid
from decimal import Decimal
from unittest.mock import patch

from sqlalchemy import inspect, text

from models.models import Base, Cardapio, Client, Pedido, TentativaPagamento


@unittest.skipUnless(os.getenv("CHECKOUT_MIGRACAO_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável isolado")
class CheckoutMigracaoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {
            "DB_HOST": "127.0.0.1", "DB_PORT": "55447", "DB_NAME": "supbar_migracao_test",
            "DB_USER": "postgres", "DB_PASSWORD": "unit-only",
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "PYTHON_DOTENV_DISABLED": "1",
            "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        })
        cls.env.start()
        cls.addClassCleanup(cls.env.stop)
        cls.db = importlib.import_module("src.database")
        cls.addClassCleanup(cls.db.engine.dispose)

    def tearDown(self):
        Base.metadata.drop_all(self.db.engine)

    def preparar(self):
        self.db.inicializar_banco()
        with self.db.Session() as session:
            cliente = Client(uuid=str(uuid.uuid4()))
            produto = Cardapio(nome="Água", preco=Decimal("2.50"), tipo="Bebidas",
                               disponivel=True, estoque_quantidade=10, estoque_reservado=2)
            session.add_all([cliente, produto])
            session.flush()
            pedido = Pedido(client_id=cliente.id, total=Decimal("5.00"),
                            status_pagamento="aguardando_pagamento")
            session.add(pedido)
            session.flush()
            for estado in ("preparado", "incerto", "pendente", "pago", "recusado"):
                session.add(TentativaPagamento(id=str(uuid.uuid4()), pedido_id=pedido.id,
                            metodo="pix", fingerprint=estado, estado=estado))
            session.commit()
            self.produto_id = produto.id

    def estados(self):
        with self.db.Session() as session:
            return {t.fingerprint: t.estado for t in session.query(TentativaPagamento).all()}

    def test_migracao_preserva_reservas_e_trata_preparado_antigo_como_incerto(self):
        self.preparar()
        with self.db.engine.begin() as conexao:
            conexao.execute(text("ALTER TABLE tentativas_pagamento "
                                "DROP COLUMN envio_iniciado_em, "
                                "DROP COLUMN envio_responsavel, "
                                "DROP COLUMN envio_concluido_em"))
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        self.assertEqual(self.estados(), {"preparado": "incerto", "incerto": "incerto",
                         "pendente": "pendente", "pago": "pago", "recusado": "recusado"})
        colunas = {c["name"] for c in inspect(self.db.engine).get_columns("tentativas_pagamento")}
        self.assertTrue({"envio_iniciado_em", "envio_responsavel", "envio_concluido_em"} <= colunas)
        with self.db.Session() as session:
            produto = session.get(Cardapio, self.produto_id)
            self.assertEqual((produto.estoque_quantidade, produto.estoque_reservado), (10, 2))
            self.assertEqual(session.query(Pedido).count(), 1)
            self.assertEqual(session.query(TentativaPagamento).count(), 5)
            self.assertTrue(all(t.envio_iniciado_em is None for t in session.query(TentativaPagamento)))

    def test_reinicializacao_preserva_tentativa_nova_ainda_nao_enviada(self):
        self.preparar()
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        self.assertEqual(self.estados(), {estado: estado for estado in
                         ("preparado", "incerto", "pendente", "pago", "recusado")})

    def test_migracao_dos_metadados_mantem_tentativas_antigas_sem_alterar_reservas(self):
        self.preparar()
        with self.db.engine.begin() as conexao:
            conexao.execute(text("ALTER TABLE tentativas_pagamento DROP COLUMN dados_integracao"))
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        with self.db.Session() as session:
            self.assertTrue(all(t.dados_integracao is None for t in session.query(TentativaPagamento)))
            produto = session.get(Cardapio, self.produto_id)
            self.assertEqual((produto.estoque_quantidade, produto.estoque_reservado), (10, 2))
        self.assertEqual(self.estados(), {estado: estado for estado in
                         ("preparado", "incerto", "pendente", "pago", "recusado")})

    def test_reinicializacao_preserva_metadados_da_primeira_chamada(self):
        self.preparar()
        dados = {"items": [{"title": "Água", "quantity": 2, "unit_price": "2.50"}],
                 "statement_descriptor": "SUPBAR", "device_id": "device-unit"}
        with self.db.Session() as session:
            tentativa = session.query(TentativaPagamento).filter_by(estado="incerto").one()
            tentativa.dados_integracao = dados
            session.commit()
            tentativa_id = tentativa.id
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        with self.db.Session() as session:
            self.assertEqual(session.get(TentativaPagamento, tentativa_id).dados_integracao, dados)


if __name__ == "__main__":
    unittest.main()
