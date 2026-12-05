"""Recusa inicial com duas chamadas da mesma tentativa de pagamento.

Execute somente em ambiente isolado, com PostgreSQL descartável em
127.0.0.1:55446/supbar_reserva_test e CHECKOUT_RESERVA_TEST_POSTGRES=1.
Não usa SQLite: este cenário depende das transações e travas do PostgreSQL.
O Mercado Pago é simulado; nenhuma chamada HTTP externa é permitida.
"""
import importlib
import os
import sys
import threading
import types
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

import requests
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from models.models import Base, Cardapio, Client, ItemPedido, MovimentoEstoque, Pedido, TentativaPagamento


@unittest.skipUnless(os.getenv("CHECKOUT_RESERVA_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável e ambiente isolado")
class ReservaRecusaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # O executor isolado fornece estas pastas dentro do scratch.
        ambiente = {nome: os.environ[nome] for nome in ("HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR") if nome in os.environ}
        ambiente.update({
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test",
            "MP_ACCESS_TOKEN": "unit-only", "MP_PUBLIC_KEY": "TEST-unit-only",
            "PYTHON_DOTENV_DISABLED": "1", "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        })
        cls.env = patch.dict(os.environ, ambiente, clear=True)
        cls.env.start()
        cls.addClassCleanup(cls.env.stop)
        cls.engine = create_engine(
            "postgresql+psycopg2://postgres@127.0.0.1:55446/supbar_reserva_test",
            connect_args={"connect_timeout": 5, "options": "-c lock_timeout=5000 -c statement_timeout=10000"},
        )
        cls.addClassCleanup(cls.engine.dispose)
        cls.Session = sessionmaker(cls.engine)
        banco = types.ModuleType("src.database")
        banco.Session, banco.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": banco})
        cls.modules.start()
        cls.addClassCleanup(cls.modules.stop)
        cls.checkout = importlib.import_module("src.services.checkout")
        cls.estoque = importlib.import_module("src.services.estoque")
        from src.routers.checkout import router
        from src.limites import limiter
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        cls.app.include_router(router)

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.addCleanup(Base.metadata.drop_all, self.engine)
        # Complementa o isolamento do SO; também detecta um HTTP esquecido no teste.
        rede = patch("requests.sessions.Session.request", side_effect=AssertionError("HTTP externo não permitido"))
        rede.start()
        self.addCleanup(rede.stop)
        provedor = patch.object(self.checkout.requests, "post", side_effect=AssertionError("Defina a resposta simulada do provedor"))
        self.enviar_mp = provedor.start()
        self.addCleanup(provedor.stop)
        self.uuid_cliente = str(uuid.uuid4())
        self.tentativa_id = str(uuid.uuid4())
        self.ip = uuid.uuid4().hex
        with self.Session() as session:
            cliente = Client(uuid=self.uuid_cliente)
            produto = Cardapio(nome="Água", tipo="Bebidas", preco=Decimal("2.50"),
                               disponivel=True, estoque_quantidade=10)
            session.add_all([cliente, produto])
            session.flush()
            pedido = Pedido(client_id=cliente.id, total=Decimal("5.00"), status="criado",
                            created_at=datetime.now(timezone.utc), status_pagamento="aguardando_pagamento")
            session.add(pedido)
            session.flush()
            session.add(ItemPedido(pedido_id=pedido.id, item_cardapio=produto.id,
                                   quantidade=2, preco_unitario=produto.preco))
            session.commit()
            self.pedido_id, self.produto_id = pedido.id, produto.id

    def corpo(self):
        return {"uuid_client": self.uuid_cliente, "tentativa_id": self.tentativa_id, "metodo": "pix",
                "payer": {"email": "buyer@example.test", "identification": {"type": "CPF", "number": "12345678909"}}}

    def pagar(self):
        with TestClient(self.app, client=(self.ip, 50000)) as navegador:
            return navegador.post(f"/pedido/{self.pedido_id}/pagamento", json=self.corpo())

    def conferir_estoque(self, estado, reservado, livre):
        with self.Session() as session:
            produto = session.get(Cardapio, self.produto_id)
            tentativa = session.get(TentativaPagamento, self.tentativa_id)
            self.assertIsNotNone(tentativa)
            produtos, receitas = self.estoque.catalogo(session)
            atual = (tentativa.estado, produto.estoque_reservado,
                     self.estoque.disponibilidade(produto, produtos, receitas))
            self.assertEqual(atual, (estado, reservado, livre),
                             f"Estado, reserva e disponível: {atual}; envios ao provedor: {self.enviar_mp.call_count}")
            self.assertEqual(produto.estoque_quantidade, 10)
            self.assertEqual(session.query(TentativaPagamento).count(), 1)
            self.assertEqual(tentativa.estoque_reserva, {str(self.produto_id): 2})
            self.assertEqual(tentativa.estoque_estado, "liberado" if reservado == 0 else "reservado")
            self.assertIsNone(tentativa.order_id)
            self.assertIsNone(tentativa.qr_code)
            pedido = session.get(Pedido, self.pedido_id)
            self.assertEqual(pedido.status_pagamento, "aguardando_pagamento")
            self.assertIsNone(pedido.id_pagamento_externo)
            self.assertIsNone(pedido.codigo_retirada)
            self.assertIsNone(pedido.pago_em)
            reservas = session.query(MovimentoEstoque).filter_by(motivo="reserva").all()
            liberacoes = session.query(MovimentoEstoque).filter_by(motivo="liberacao").all()
            self.assertEqual(len(reservas), 1)
            self.assertEqual(reservas[0].reserva_delta, 2)
            self.assertEqual(len(liberacoes), 1 if reservado == 0 else 0)
            if liberacoes:
                self.assertEqual(liberacoes[0].reserva_delta, -2)
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="venda").count(), 0)

    def conferir_chave_dos_envios(self):
        for envio in self.enviar_mp.call_args_list:
            self.assertEqual(envio.kwargs["headers"]["X-Idempotency-Key"], self.tentativa_id)
            self.assertEqual(envio.kwargs["json"]["external_reference"], f"supbar-{self.pedido_id}-{self.tentativa_id}")
            self.assertEqual(envio.kwargs["json"]["total_amount"], "5.00")

    def recusa_inicial(self, codigo):
        # Esta fixture representa uma recusa sem cobrança criada. Não generaliza
        # a semântica de qualquer erro 400/422 real do Mercado Pago.
        self.enviar_mp.return_value = Mock(status_code=codigo)
        self.enviar_mp.side_effect = None
        resposta = self.pagar()
        self.assertEqual(resposta.status_code, 422, resposta.text)
        self.conferir_estoque("recusado", 0, 10)
        repetida = self.pagar()
        self.assertEqual(repetida.status_code, 200, repetida.text)
        self.assertEqual(repetida.json()["status"], "recusado")
        self.conferir_estoque("recusado", 0, 10)
        self.assertEqual(self.enviar_mp.call_count, 1)
        self.conferir_chave_dos_envios()

    def test_recusa_inicial_400_libera_uma_vez(self):
        self.recusa_inicial(400)

    def test_recusa_inicial_422_libera_uma_vez(self):
        self.recusa_inicial(422)

    def duplicata_antes_do_primeiro_envio(self, codigo):
        self.enviar_mp.return_value = Mock(status_code=codigo)
        self.enviar_mp.side_effect = None
        reserva_salva, retomar = threading.Event(), threading.Event()
        buscar_pedido = self.checkout.buscar_pedido
        trava = threading.Lock()
        chamadas = 0

        def pausar(session, pedido_id, uuid_cliente):
            nonlocal chamadas
            with trava:
                chamadas += 1
                segunda_busca = chamadas == 2
            if segunda_busca:
                # A primeira transação já terminou. Pausa antes de a segunda
                # travar o pedido, permitindo que a duplicata chegue primeiro.
                reserva_salva.set()
                if not retomar.wait(timeout=10):
                    raise AssertionError("A primeira chamada não foi retomada")
            return buscar_pedido(session, pedido_id, uuid_cliente)

        with patch.object(self.checkout, "buscar_pedido", side_effect=pausar):
            with ThreadPoolExecutor(max_workers=1) as executor:
                primeira = executor.submit(self.pagar)
                try:
                    self.assertTrue(reserva_salva.wait(timeout=10), "A reserva não chegou ao ponto esperado")
                    self.enviar_mp.assert_not_called()
                    self.conferir_estoque("preparado", 2, 8)
                    segunda = self.pagar()  # Mesmo pedido, tentativa, corpo e chave.
                finally:
                    retomar.set()
                resposta_primeira = primeira.result(timeout=15)

        self.conferir_estoque("recusado", 0, 10)
        # A chamada que encontra a recusa já salva pode somente devolver o estado.
        for resposta in (resposta_primeira, segunda):
            self.assertIn(resposta.status_code, (200, 422), resposta.text)
            if resposta.status_code == 200:
                self.assertEqual(resposta.json()["status"], "recusado")
        self.assertEqual(self.enviar_mp.call_count, 1)
        self.conferir_chave_dos_envios()
        repetida = self.pagar()
        self.assertEqual(repetida.status_code, 200, repetida.text)
        self.assertEqual(repetida.json()["status"], "recusado")
        self.conferir_estoque("recusado", 0, 10)
        self.assertEqual(self.enviar_mp.call_count, 1)

    def test_mesma_tentativa_concorrente_com_recusa_400_libera_reserva(self):
        self.duplicata_antes_do_primeiro_envio(400)

    def test_mesma_tentativa_concorrente_com_recusa_422_libera_reserva(self):
        self.duplicata_antes_do_primeiro_envio(422)

    def timeout_seguido_de_recusa(self, codigo):
        self.enviar_mp.side_effect = requests.Timeout("Resposta simulada perdida depois do envio")
        resposta = self.pagar()
        self.assertEqual(resposta.status_code, 200, resposta.text)
        self.assertEqual(resposta.json()["status"], "incerto")
        self.conferir_estoque("incerto", 2, 8)
        self.enviar_mp.side_effect = None
        self.enviar_mp.return_value = Mock(status_code=codigo)
        repetida = self.pagar()
        self.assertEqual(repetida.status_code, 502, repetida.text)
        self.conferir_estoque("incerto", 2, 8)
        self.assertEqual(self.enviar_mp.call_count, 2)
        self.conferir_chave_dos_envios()

    def test_timeout_seguido_de_400_preserva_reserva(self):
        self.timeout_seguido_de_recusa(400)

    def test_timeout_seguido_de_422_preserva_reserva(self):
        self.timeout_seguido_de_recusa(422)

    def test_aprovacao_apos_timeout_baixa_estoque_uma_vez(self):
        self.enviar_mp.side_effect = requests.Timeout("Resposta simulada perdida depois do envio")
        resposta = self.pagar()
        self.assertEqual(resposta.status_code, 200, resposta.text)
        self.conferir_estoque("incerto", 2, 8)
        dados = {"id": "ORD-TEST-RESERVA", "external_reference": f"supbar-{self.pedido_id}-{self.tentativa_id}",
                 "total_amount": "5.00", "status": "processed", "status_detail": "accredited"}
        self.assertTrue(self.checkout.receber_order_transparente(dados))
        with self.Session() as session:
            codigo = session.get(Pedido, self.pedido_id).codigo_retirada
            self.assertTrue(codigo)
        self.assertTrue(self.checkout.receber_order_transparente(dados))
        with self.Session() as session:
            produto = session.get(Cardapio, self.produto_id)
            self.assertEqual((produto.estoque_quantidade, produto.estoque_reservado), (8, 0))
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="venda").count(), 1)
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="liberacao").count(), 0)
            tentativa = session.get(TentativaPagamento, self.tentativa_id)
            self.assertEqual((tentativa.estado, tentativa.estoque_estado), ("pago", "vendido"))
            pedido = session.get(Pedido, self.pedido_id)
            self.assertEqual(pedido.status_pagamento, "pago")
            self.assertEqual(pedido.codigo_retirada, codigo)
            self.assertIsNotNone(pedido.pago_em)
        self.assertEqual(self.enviar_mp.call_count, 1)
        self.conferir_chave_dos_envios()


if __name__ == "__main__":
    unittest.main()
