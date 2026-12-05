"""Limites das rotas reais, sem acessar a API ou o Mercado Pago.

Limites para 30 clientes no mesmo IP, com SQLite isolado por padrão.
WIFI_TEST_POSTGRES=1 permite também o teste simultâneo em banco descartável
local: 127.0.0.1:55445/supbar_wifi_test.
"""
import importlib
import os
import sys
import types
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import Base, Cardapio, Client, ItemPedido, Pedido


class LimitesWifiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.postgres = os.getenv("WIFI_TEST_POSTGRES") == "1"
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "bar-unit-only",
            "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test",
            "MP_ACCESS_TOKEN": "unit-only",
        }, clear=True)
        cls.env.start()
        cls.engine = (create_engine("postgresql+psycopg2://postgres@127.0.0.1:55445/supbar_wifi_test")
                      if cls.postgres else create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.router = importlib.import_module("src.routers.cliente")
        from src.limites import limiter
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        cls.app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
        cls.app.include_router(cls.router.router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        # Um IP simulado diferente por teste, sem reaproveitar contadores anteriores.
        self.ip = "wifi-" + uuid.uuid4().hex
        self.client = TestClient(self.app, client=(self.ip, 50000))
        with self.Session() as session:
            produto = Cardapio(nome="Água", preco=Decimal("2.50"), tipo="Bebidas", disponivel=True)
            session.add(produto)
            session.commit()
            self.produto_id = produto.id

    def tearDown(self):
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def criar_clientes(self, quantidade):
        clientes = [str(uuid.uuid4()) for _ in range(quantidade)]
        with self.Session() as session:
            session.add_all([Client(uuid=cliente) for cliente in clientes])
            session.commit()
        return clientes

    def enviar_pedido(self, cliente, navegador=None, **opcoes):
        return (navegador or self.client).post("/pedido", json={
            "uuid_client": cliente,
            "itens": [{"item_id": self.produto_id, "quantidade": 1}],
        }, **opcoes)

    def test_trinta_clientes_no_mesmo_ip_podem_se_identificar_e_pedir(self):
        clientes, pedidos = [], []
        for _ in range(30):
            resposta = self.client.post("/clientes")
            self.assertEqual(resposta.status_code, 200, resposta.text)
            self.assertEqual(set(resposta.json()), {"uuid"})
            clientes.append(resposta.json()["uuid"])
        for cliente in clientes:
            resposta = self.enviar_pedido(cliente)
            self.assertEqual(resposta.status_code, 200, resposta.text)
            self.assertEqual(set(resposta.json()), {"pedido_id", "total"})
            self.assertEqual(resposta.json()["total"], "2.50")
            pedidos.append(resposta.json()["pedido_id"])
        self.assertEqual(len(set(clientes)), 30)
        self.assertEqual(len(set(pedidos)), 30)
        with self.Session() as session:
            self.assertEqual(session.query(Client).count(), 30)
            self.assertEqual(session.query(Pedido).count(), 30)
            self.assertEqual(session.query(ItemPedido).count(), 30)
            self.assertEqual(session.query(Pedido).filter_by(status_pagamento="aguardando_pagamento").count(), 30)

    def test_limite_individual_nao_bloqueia_outro_cliente_no_mesmo_ip(self):
        cliente, outro_cliente = self.criar_clientes(2)
        for _ in range(20):
            self.assertEqual(self.enviar_pedido(cliente).status_code, 200)
        self.assertEqual(self.enviar_pedido(cliente).status_code, 429)
        self.assertEqual(self.enviar_pedido(outro_cliente).status_code, 200)
        with self.Session() as session:
            self.assertEqual(session.query(Pedido).count(), 21)

    def test_mudar_ip_ou_cabecalhos_nao_reinicia_limite_do_cliente(self):
        cliente = self.criar_clientes(1)[0]
        for _ in range(20):
            self.assertEqual(self.enviar_pedido(cliente).status_code, 200)
        with TestClient(self.app, client=("outro-" + self.ip, 50001)) as outro_ip:
            resposta = self.enviar_pedido(cliente, outro_ip, headers={
                "X-Forwarded-For": "198.51.100.2",
                "X-Real-IP": "198.51.100.3",
                "X-Client-ID": str(uuid.uuid4()),
            })
            self.assertEqual(resposta.status_code, 429)
        with self.Session() as session:
            self.assertEqual(session.query(Pedido).count(), 20)

    def test_identificacao_ainda_tem_limite_por_ip(self):
        for _ in range(120):
            self.assertEqual(self.client.post("/clientes").status_code, 200)
        resposta = self.client.post("/clientes", headers={"X-Forwarded-For": "198.51.100.2"})
        self.assertEqual(resposta.status_code, 429)
        with TestClient(self.app, client=("outro-" + self.ip, 50001)) as outro_ip:
            self.assertEqual(outro_ip.post("/clientes").status_code, 200)
        with self.Session() as session:
            self.assertEqual(session.query(Client).count(), 121)

    def test_pedidos_ainda_tem_limite_total_por_ip_com_clientes_diferentes(self):
        clientes = self.criar_clientes(121)
        for cliente in clientes[:120]:
            self.assertEqual(self.enviar_pedido(cliente).status_code, 200)
        resposta = self.enviar_pedido(clientes[-1], headers={"X-Forwarded-For": "198.51.100.2"})
        self.assertEqual(resposta.status_code, 429)
        with TestClient(self.app, client=("outro-" + self.ip, 50001)) as outro_ip:
            self.assertEqual(self.enviar_pedido(clientes[-1], outro_ip).status_code, 200)
        with self.Session() as session:
            self.assertEqual(session.query(Pedido).count(), 121)

    def test_cliente_inexistente_e_corpo_invalido_nao_criam_pedidos(self):
        self.assertEqual(self.enviar_pedido(str(uuid.uuid4())).status_code, 404)
        self.assertEqual(self.client.post("/pedido", json={"itens": []}).status_code, 422)
        self.assertEqual(self.client.post("/pedido", json={"pedido": {"uuid_client": "invalido", "itens": []}}).status_code, 422)
        with self.Session() as session:
            self.assertEqual(session.query(Pedido).count(), 0)
        cliente = self.criar_clientes(1)[0]
        self.assertEqual(self.enviar_pedido(cliente).status_code, 200)

    def test_uuid_nao_aparece_na_chave_do_contador(self):
        from src.limites import chave_cliente
        from starlette.requests import Request
        cliente = str(uuid.uuid4())
        request = Request({"type": "http"})
        request.state.uuid_cliente = cliente
        chave = chave_cliente(request)
        self.assertNotIn(cliente, chave)
        self.assertEqual(chave, chave_cliente(request))
        request.state.uuid_cliente = str(uuid.uuid4())
        self.assertNotEqual(chave, chave_cliente(request))

    def test_trinta_clientes_simultaneos_no_mesmo_ip_com_postgres(self):
        if not self.postgres:
            self.skipTest("Requer WIFI_TEST_POSTGRES=1 e banco local descartável")
        barreira = Barrier(30)

        def comprar(numero):
            with TestClient(self.app, client=(self.ip, 50000 + numero)) as navegador:
                barreira.wait(timeout=30)
                cliente = navegador.post("/clientes")
                if cliente.status_code != 200:
                    barreira.abort()
                    raise AssertionError(cliente.text)
                barreira.wait(timeout=30)
                pedido = self.enviar_pedido(cliente.json()["uuid"], navegador)
                return cliente, pedido

        with ThreadPoolExecutor(max_workers=30) as executor:
            resultados = list(executor.map(comprar, range(30)))
        for cliente, pedido in resultados:
            self.assertEqual(cliente.status_code, 200, cliente.text)
            self.assertEqual(pedido.status_code, 200, pedido.text)
            self.assertEqual(pedido.json()["total"], "2.50")
        self.assertEqual(len({cliente.json()["uuid"] for cliente, _ in resultados}), 30)
        self.assertEqual(len({pedido.json()["pedido_id"] for _, pedido in resultados}), 30)
        with self.Session() as session:
            self.assertEqual(session.query(Client).count(), 30)
            self.assertEqual(session.query(Pedido).count(), 30)
            self.assertEqual(session.query(ItemPedido).count(), 30)
