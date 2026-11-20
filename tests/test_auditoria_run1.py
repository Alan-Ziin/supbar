"""Validação independente de confirmação legada e concorrência de estoque.

AUDITORIA_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_auditoria_run1.py -v

Usa apenas o PostgreSQL descartável em 127.0.0.1:55444/supbar_audit_test.
Sem a flag, somente os testes sequenciais rodam, em SQLite. Execute este
arquivo em um processo separado dos demais testes, que também isolam imports.
Todas as chamadas HTTP externas são bloqueadas; o provedor é simulado.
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

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import (Base, Cardapio, Client, ComponenteCombo, ItemPedido,
                           MovimentoEstoque, Pedido, TentativaPagamento)


class AuditoriaRun1Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "audit-bar-only", "DONO_API_KEY": "audit-owner-only",
            "FRONTEND_URL": "https://audit.example.test",
            "MP_ACCESS_TOKEN": "audit-only", "MP_PUBLIC_KEY": "TEST-audit-only",
            "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        })
        cls.env.start()
        cls.postgres = os.getenv("AUDITORIA_TEST_POSTGRES") == "1"
        cls.engine = (create_engine(
            "postgresql+psycopg2://postgres:audit-local-only@127.0.0.1:55444/supbar_audit_test",
            connect_args={"options": "-c lock_timeout=5000 -c statement_timeout=10000"},
        ) if cls.postgres else create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool,
        ))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.checkout = importlib.import_module("src.services.checkout")
        cls.stock = importlib.import_module("src.services.estoque")
        cls.customers = importlib.import_module("src.routers.cliente")
        from src.routers.checkout import router
        from src.limites import limiter
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        cls.app.include_router(router)
        cls.app.include_router(cls.customers.router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.owner = str(uuid.uuid4())
        with self.Session() as session:
            customer = Client(uuid=self.owner)
            session.add(customer)
            session.add_all([
                Cardapio(id=1, nome="Última água", tipo="Bebidas", preco=Decimal("2.50"),
                         disponivel=True, estoque_quantidade=1),
                Cardapio(id=2, nome="Energético", tipo="Bebidas", preco=Decimal("5.00"),
                         disponivel=True, estoque_quantidade=2),
                Cardapio(id=3, nome="Dupla", tipo="Combos", preco=Decimal("9.00"), disponivel=True),
            ])
            session.flush()
            self.customer_id = customer.id
            session.add(ComponenteCombo(combo_id=3, componente_id=2, quantidade=2))
            session.commit()
        self.client = TestClient(self.app, client=(uuid.uuid4().hex, 50000))
        self.network = patch("requests.sessions.Session.request", side_effect=AssertionError("HTTP externo não previsto"))
        self.network.start()
        self.provider = patch.object(self.checkout, "_criar_no_mp", side_effect=self.pending)
        self.create_mp = self.provider.start()

    def tearDown(self):
        self.provider.stop()
        self.network.stop()
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def create_order(self, product=1, legacy=False):
        # Fixtures são independentes do endpoint de criação; a disputa testada é
        # a reserva na rota de pagamento, quando pedidos já existem no banco.
        with self.Session() as session:
            item = session.get(Cardapio, product)
            order = Pedido(client_id=self.customer_id, total=item.preco, status="criado",
                           created_at=datetime.now(timezone.utc), status_pagamento="aguardando_pagamento",
                           id_pagamento_externo="ORD-LEGACY" if legacy else None)
            session.add(order)
            session.flush()
            session.add(ItemPedido(pedido_id=order.id, item_cardapio=product, quantidade=1,
                                   preco_unitario=item.preco))
            session.commit()
            return order.id

    def body(self):
        return {"uuid_client": self.owner, "tentativa_id": str(uuid.uuid4()), "metodo": "pix",
                "payer": {"email": "buyer@example.test", "identification": {"type": "CPF", "number": "12345678909"}}}

    def pay(self, order_id, body):
        # Cliente ASGI separado por requisição, assim como conexões reais distintas.
        with TestClient(self.app, client=(uuid.uuid4().hex, 50000)) as client:
            return client.post(f"/pedido/{order_id}/pagamento", json=body)

    def pending(self, order, attempt, body):
        data = {"id": "ORD" + attempt.id.replace("-", ""),
                "external_reference": self.checkout.referencia(attempt),
                "total_amount": str(order.total), "status": "action_required", "status_detail": "waiting_transfer",
                "transactions": {"payments": [{"payment_method": {"id": "pix", "qr_code": "AUDIT-PIX"}}]}}
        return Mock(status_code=201, json=lambda: data)

    def assert_unpaid(self, order_id):
        with self.Session() as session:
            order = session.get(Pedido, order_id)
            self.assertEqual(order.status_pagamento, "aguardando_pagamento")
            self.assertIsNone(order.pago_em)
            self.assertIsNone(order.codigo_retirada)

    def confirm_legacy(self, detail="accredited", **changes):
        order_id = self.create_order(legacy=True)
        data = {"id": "ORD-LEGACY", "total_amount": "2.50", "external_reference": str(order_id),
                "status": "processed", "status_detail": detail, **changes}
        if detail is None:
            data.pop("status_detail")
        with patch.object(self.customers, "consultar_order", return_value=data):
            response = self.client.post(f"/pedido/{order_id}/confirmar-pagamento", json={"uuid_client": self.owner})
        return order_id, response

    def test_legacy_processed_without_accredited_must_not_grant_pickup(self):
        order_id, response = self.confirm_legacy("pending")
        self.assertEqual(response.status_code, 200, response.text)
        self.assert_unpaid(order_id)
        self.assertEqual(response.json()["status_pagamento"], "aguardando_pagamento")

    def test_legacy_processed_without_detail_must_not_grant_pickup(self):
        order_id, response = self.confirm_legacy(None)
        self.assertEqual(response.status_code, 200, response.text)
        self.assert_unpaid(order_id)

    def test_legacy_processed_accredited_still_confirms_idempotently(self):
        order_id, response = self.confirm_legacy()
        self.assertEqual(response.status_code, 200, response.text)
        with self.Session() as session:
            order = session.get(Pedido, order_id)
            self.assertEqual(order.status_pagamento, "pago")
            code, paid_at = order.codigo_retirada, order.pago_em
            self.assertTrue(code)
        with patch.object(self.customers, "consultar_order") as consult:
            again = self.client.post(f"/pedido/{order_id}/confirmar-pagamento", json={"uuid_client": self.owner})
        self.assertEqual(again.status_code, 200, again.text)
        consult.assert_not_called()
        with self.Session() as session:
            order = session.get(Pedido, order_id)
            self.assertEqual((order.codigo_retirada, order.pago_em), (code, paid_at))

    def test_legacy_accredited_with_wrong_total_or_reference_is_not_paid(self):
        for changes in ({"total_amount": "0.01"}, {"external_reference": "999999"}, {"status": "created"}):
            with self.subTest(changes=changes):
                order_id, response = self.confirm_legacy(**changes)
                self.assertEqual(response.status_code, 200, response.text)
                self.assert_unpaid(order_id)

    def simultaneous_reservations(self, products):
        orders = [self.create_order(product) for product in products]
        bodies = [self.body() for _ in orders]
        barrier = threading.Barrier(len(orders), timeout=10)
        reserve = self.checkout.reservar

        def synchronized_reserve(*args):
            barrier.wait()  # Cada transação já travou seu pedido; nenhuma reservou ainda.
            return reserve(*args)

        with patch.object(self.checkout, "reservar", side_effect=synchronized_reserve):
            with ThreadPoolExecutor(max_workers=len(orders)) as executor:
                futures = [executor.submit(self.pay, order, body) for order, body in zip(orders, bodies)]
                responses = [future.result(timeout=20) for future in futures]
        self.assertEqual(sorted(r.status_code for r in responses), [200] + [409] * (len(orders) - 1))
        self.assertEqual(self.create_mp.call_count, 1)
        with self.Session() as session:
            self.assertEqual(session.query(TentativaPagamento).count(), 1)
            movements = session.query(MovimentoEstoque).all()
            self.assertEqual(len(movements), 1)
            self.assertEqual(movements[0].motivo, "reserva")
            product = session.get(Cardapio, movements[0].produto_id)
            self.assertLessEqual(product.estoque_reservado, product.estoque_quantidade)
            self.assertEqual(product.estoque_reservado, movements[0].reserva_delta)
            self.assertEqual(product.estoque_quantidade, 1 if product.id == 1 else 2)
        for order, response in zip(orders, responses):
            self.assert_unpaid(order)
            if response.status_code == 409:
                with self.Session() as session:
                    self.assertIsNone(session.get(Pedido, order).id_pagamento_externo)

    @unittest.skipUnless(os.getenv("AUDITORIA_TEST_POSTGRES") == "1", "Concorrência exige PostgreSQL real")
    def test_concurrent_three_checkouts_for_last_unit_cannot_oversell(self):
        self.simultaneous_reservations([1, 1, 1])

    @unittest.skipUnless(os.getenv("AUDITORIA_TEST_POSTGRES") == "1", "Concorrência exige PostgreSQL real")
    def test_concurrent_combo_and_single_item_share_component_stock(self):
        self.simultaneous_reservations([3, 2])

    @unittest.skipUnless(os.getenv("AUDITORIA_TEST_POSTGRES") == "1", "Concorrência exige PostgreSQL real")
    def test_second_key_between_transactions_cannot_reserve_or_charge_again(self):
        order_id, first_body, second_body = self.create_order(), self.body(), self.body()
        between_transactions, resume = threading.Event(), threading.Event()
        original_find = self.checkout.buscar_pedido
        calls = 0

        def find(session, pedido_id, customer):
            nonlocal calls
            calls += 1
            if calls == 2:
                between_transactions.set()
                if not resume.wait(timeout=10):
                    raise AssertionError("A segunda transação não foi retomada")
            return original_find(session, pedido_id, customer)

        with patch.object(self.checkout, "buscar_pedido", side_effect=find):
            with ThreadPoolExecutor(max_workers=1) as executor:
                first = executor.submit(self.pay, order_id, first_body)
                try:
                    self.assertTrue(between_transactions.wait(timeout=10))
                    second = self.pay(order_id, second_body)
                    self.assertEqual(second.status_code, 409, second.text)
                    self.create_mp.assert_not_called()
                finally:
                    resume.set()
                self.assertEqual(first.result(timeout=15).status_code, 200)
        with self.Session() as session:
            self.assertEqual(session.query(TentativaPagamento).count(), 1)
            self.assertEqual(session.query(MovimentoEstoque).count(), 1)
            self.assertEqual(session.get(Cardapio, 1).estoque_reservado, 1)
        self.assertEqual(self.create_mp.call_count, 1)

    @unittest.skipUnless(os.getenv("AUDITORIA_TEST_POSTGRES") == "1", "Concorrência exige PostgreSQL real")
    def test_concurrent_duplicate_webhooks_debit_stock_only_once(self):
        order_id, body = self.create_order(), self.body()
        response = self.pay(order_id, body)
        self.assertEqual(response.status_code, 200, response.text)
        with self.Session() as session:
            attempt = session.get(TentativaPagamento, body["tentativa_id"])
            data = {"id": attempt.order_id, "external_reference": self.checkout.referencia(attempt),
                    "total_amount": "2.50", "status": "processed", "status_detail": "accredited"}
        barrier = threading.Barrier(4, timeout=10)

        def webhook():
            barrier.wait()
            return self.checkout.receber_order_transparente(data)

        with ThreadPoolExecutor(max_workers=4) as executor:
            futures = [executor.submit(webhook) for _ in range(4)]
            self.assertTrue(all(f.result(timeout=20) for f in futures))
        with self.Session() as session:
            product = session.get(Cardapio, 1)
            self.assertEqual((product.estoque_quantidade, product.estoque_reservado), (0, 0))
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="venda").count(), 1)
            order = session.get(Pedido, order_id)
            code = order.codigo_retirada
            self.assertEqual(order.status_pagamento, "pago")
        self.checkout.receber_order_transparente(data)
        with self.Session() as session:
            self.assertEqual(session.get(Pedido, order_id).codigo_retirada, code)


if __name__ == "__main__":
    unittest.main()
