"""Limite de unidades: validação real da rota, com banco SQLite isolado.

python -m unittest discover -s tests -p test_limite_pedido.py -v
Não acessa serviços externos nem banco real.
"""
import importlib
import os
import sys
import types
import unittest
import uuid
from decimal import Decimal
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import Base, Cardapio, Client, ItemPedido, Pedido


class LimitePedidoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {"BAR_API_KEY": "unit-only", "FRONTEND_URL": "https://example.test", "MP_ACCESS_TOKEN": "unit-only"})
        cls.env.start()
        cls.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.router = importlib.import_module("src.routers.cliente")
        from src.limites import limiter
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        cls.app.include_router(cls.router.router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.uuid_cliente = str(uuid.uuid4())
        with self.Session() as session:
            session.add(Client(uuid=self.uuid_cliente))
            session.add_all([Cardapio(id=1, nome="Água", preco=Decimal("2.50"), tipo="Bebidas", disponivel=True),
                             Cardapio(id=2, nome="Combo", preco=Decimal("20.00"), tipo="Combos", disponivel=True)])
            session.commit()
        self.client = TestClient(self.app, client=(uuid.uuid4().hex, 50000))

    def tearDown(self):
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def enviar(self, itens):
        return self.client.post("/pedido", json={"uuid_client": self.uuid_cliente, "itens": itens})

    def test_dez_unidades_do_mesmo_produto_sao_aceitas_com_total_do_banco(self):
        resposta = self.enviar([{"item_id": 1, "quantidade": 10}])
        self.assertEqual(resposta.status_code, 200, resposta.text)
        self.assertEqual(resposta.json()["total"], "25.00")
        with self.Session() as session:
            self.assertEqual(session.query(ItemPedido).one().quantidade, 10)
            self.assertEqual(session.query(Pedido).one().status_pagamento, "aguardando_pagamento")

    def test_bebidas_e_combos_somam_o_mesmo_limite(self):
        resposta = self.enviar([{"item_id": 1, "quantidade": 6}, {"item_id": 2, "quantidade": 4}])
        self.assertEqual(resposta.status_code, 200, resposta.text)
        self.assertEqual(resposta.json()["total"], "95.00")

    def test_onze_unidades_distribuidas_sao_recusadas_antes_de_acessar_banco(self):
        with patch.object(self.router, "Session", side_effect=AssertionError("Não deve acessar banco")):
            resposta = self.enviar([{"item_id": 1, "quantidade": 6}, {"item_id": 2, "quantidade": 5}])
        self.assertEqual(resposta.status_code, 422, resposta.text)
        self.assertIn("10 unidades", resposta.text)

    def test_repetir_o_mesmo_id_em_linhas_nao_contorna_limite(self):
        resposta = self.enviar([{"item_id": 1, "quantidade": 6}, {"item_id": 1, "quantidade": 5}])
        self.assertEqual(resposta.status_code, 422)
        with self.Session() as session:
            self.assertEqual(session.query(Pedido).count(), 0)
            self.assertEqual(session.query(ItemPedido).count(), 0)

    def test_mais_de_dez_linhas_ou_unidades_de_um_item_sao_recusadas(self):
        casos = [[{"item_id": 1, "quantidade": 11}], [{"item_id": 1, "quantidade": 20}],
                 [{"item_id": 1, "quantidade": 1}] * 11]
        for itens in casos:
            with self.subTest(itens=itens):
                self.assertEqual(self.enviar(itens).status_code, 422)

    def test_quantidades_zero_negativas_fracionarias_e_pedido_vazio_continuam_invalidos(self):
        for itens in [[], [{"item_id": 1, "quantidade": 0}], [{"item_id": 1, "quantidade": -1}], [{"item_id": 1, "quantidade": 1.5}]]:
            with self.subTest(itens=itens):
                self.assertEqual(self.enviar(itens).status_code, 422)

    def test_pedido_ja_criado_nao_e_alterado_pelo_novo_limite(self):
        with self.Session() as session:
            cliente = session.query(Client).one()
            pedido = Pedido(client_id=cliente.id, total=Decimal("50.00"), status="criado", status_pagamento="aguardando_pagamento")
            session.add(pedido)
            session.flush()
            session.add(ItemPedido(pedido_id=pedido.id, item_cardapio=1, quantidade=20, preco_unitario=Decimal("2.50")))
            session.commit()
        resposta = self.client.get(f"/clientes/{self.uuid_cliente}/pedidos")
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()[0]["itens"][0]["quantidade"], 20)
