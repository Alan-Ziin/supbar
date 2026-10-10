"""PostgreSQL isolado; chamadas ao Mercado Pago são simuladas.

Execute: python -m unittest discover -s tests -v
"""
import importlib
import os
import subprocess
import sys
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

import psycopg2
from psycopg2 import sql
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

from models.models import Base


class PixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.database = "supbar_pix_test_" + uuid.uuid4().hex[:12]
        connection = {
            "host": os.getenv("TEST_DB_HOST", "127.0.0.1"),
            "port": os.getenv("TEST_DB_PORT", "5432"),
            "user": os.getenv("TEST_DB_USER", "supbar"),
            "password": os.getenv("TEST_DB_PASSWORD", ""),
        }
        cls.admin = psycopg2.connect(**connection, dbname="postgres")
        cls.admin.autocommit = True
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(cls.database)))
        cls.environment = patch.dict(os.environ, {
            "DB_HOST": connection["host"], "DB_PORT": str(connection["port"]),
            "DB_USER": connection["user"], "DB_PASSWORD": connection["password"],
            "DB_NAME": cls.database, "BAR_API_KEY": "pix-local-only",
            "MP_ACCESS_TOKEN": "pix-local-only", "MP_MODO_TESTE": "1",
            "MP_EMAIL_PAGADOR": "test@testuser.com",
            "MP_WEBHOOK_SECRET": "pix-local-webhook-only",
        })
        cls.environment.start()

        # Reproduz um banco anterior ao deploy: tabela e pedido sem o campo novo.
        old_engine = create_engine(URL.create("postgresql+psycopg2", database=cls.database,
            host=connection["host"], port=int(connection["port"]),
            username=connection["user"], password=connection["password"]))
        Base.metadata.create_all(old_engine)
        with old_engine.begin() as database:
            database.execute(text("ALTER TABLE pedidos DROP COLUMN chave_idempotencia_pix, "
                                  "DROP COLUMN referencia_checkout, DROP COLUMN checkout_iniciado"))
            client_id = database.execute(text("INSERT INTO clients (uuid) VALUES (:uuid) RETURNING id"),
                {"uuid": str(uuid.uuid4())}).scalar_one()
            cls.migrated_order = database.execute(text(
                "INSERT INTO pedidos (client_id, total, status, status_pagamento) "
                "VALUES (:client_id, 12.50, 'criado', 'aguardando_pagamento') RETURNING id"),
                {"client_id": client_id}).scalar_one()
        old_engine.dispose()
        cls.main = (importlib.reload(sys.modules["src.main"]) if "src.main" in sys.modules
                    else importlib.import_module("src.main"))

    @classmethod
    def tearDownClass(cls):
        cls.main.engine.dispose()
        cls.environment.stop()
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(cls.database)))
        cls.admin.close()

    def setUp(self):
        self.owner = str(uuid.uuid4())
        self.order_id = "ORD" + uuid.uuid4().hex[:24]
        with self.main.Session() as session:
            customer = self.main.Client(uuid=self.owner)
            session.add(customer)
            session.flush()
            order = self.main.Pedido(client_id=customer.id, total=Decimal("10.00"),
                status="criado", status_pagamento="aguardando_pagamento",
                created_at=datetime.now(timezone.utc))
            session.add(order)
            session.commit()
            self.pedido_id = order.id
            self.initial_key = order.chave_idempotencia_pix
        self.client = TestClient(self.main.app, client=("test-" + uuid.uuid4().hex, 50000))

    def tearDown(self):
        self.client.close()

    def pix(self, owner=None):
        return self.client.post(f"/pedido/{self.pedido_id}/pix",
            json={"uuid_client": owner or self.owner})

    def state(self):
        with self.main.Session() as session:
            order = session.get(self.main.Pedido, self.pedido_id)
            return order.chave_idempotencia_pix, order.id_pagamento_externo

    def legacy(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).chave_idempotencia_pix = None
            session.commit()

    def response(self):
        response = Mock(status_code=201)
        response.json.return_value = {
            "id": self.order_id, "status": "created", "total_amount": "10.00",
            "external_reference": str(self.pedido_id),
            "transactions": {"payments": [{"payment_method": {"qr_code": "test-pix"}}]},
        }
        return response

    @staticmethod
    def conflict(code="order_inconsistent_state", status=409):
        response = Mock(status_code=status)
        response.json.return_value = {"errors": [{"code": code}]}
        return response

    def test_migration_preserves_existing_order_and_repeated_startup(self):
        with self.main.Session() as session:
            order = session.get(self.main.Pedido, self.migrated_order)
            self.assertEqual(order.total, Decimal("12.50"))
            self.assertIsNone(order.chave_idempotencia_pix)
            self.assertIsNone(order.referencia_checkout)
            self.assertIsNone(order.checkout_iniciado)
        startup = subprocess.run([sys.executable, "-c", "import src.main"],
            capture_output=True, text=True, timeout=15)
        self.assertEqual(startup.returncode, 0, startup.stderr)
        with self.main.Session() as session:
            self.assertEqual(session.get(self.main.Pedido, self.migrated_order).total, Decimal("12.50"))

    def test_new_orders_get_distinct_keys_saved_before_gateway_call(self):
        with self.main.Session() as session:
            order = self.main.Pedido(total=Decimal("10.00"))
            session.add(order)
            session.commit()
            self.assertNotEqual(order.chave_idempotencia_pix, self.initial_key)
        self.assertEqual(str(uuid.UUID(self.initial_key)), self.initial_key)

        def create(*args, **kwargs):
            self.assertEqual(kwargs["headers"]["X-Idempotency-Key"], self.state()[0])
            return self.response()

        with patch.object(self.main.requests, "post", side_effect=create):
            self.assertEqual(self.pix().status_code, 200)
        self.assertEqual(self.state(), (self.initial_key, self.order_id))

    def test_reopening_pix_reads_existing_order_without_creating_another(self):
        with patch.object(self.main.requests, "post", return_value=self.response()) as create:
            self.assertEqual(self.pix().status_code, 200)
        create.assert_called_once()
        response = self.response()
        response.status_code = 200
        with patch.object(self.main.requests, "post") as create, patch.object(
                self.main.requests, "get", return_value=response) as read:
            result = self.pix()
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["qr_code"], "test-pix")
            create.assert_not_called()
            self.assertIn(self.order_id, read.call_args.args[0])

    def test_explicit_legacy_conflict_changes_key_once_and_retries(self):
        self.legacy()
        with patch.object(self.main.requests, "post", side_effect=[self.conflict(), self.response()]) as create:
            self.assertEqual(self.pix().status_code, 200)
        first, second = create.call_args_list
        self.assertEqual(first.kwargs["headers"]["X-Idempotency-Key"], f"pedido-{self.pedido_id}")
        new_key = second.kwargs["headers"]["X-Idempotency-Key"]
        self.assertEqual(str(uuid.UUID(new_key)), new_key)
        self.assertEqual(self.state(), (new_key, self.order_id))

    def test_timeout_after_key_change_keeps_the_new_key_for_next_attempt(self):
        self.legacy()
        with patch.object(self.main.requests, "post",
                side_effect=[self.conflict(), self.main.requests.Timeout()]) as create:
            self.assertEqual(self.pix().status_code, 502)
        new_key = create.call_args_list[1].kwargs["headers"]["X-Idempotency-Key"]
        self.assertEqual(self.state(), (new_key, None))
        with patch.object(self.main.requests, "post", return_value=self.response()) as create:
            self.assertEqual(self.pix().status_code, 200)
            create.assert_called_once()
            self.assertEqual(create.call_args.kwargs["headers"]["X-Idempotency-Key"], new_key)

    def test_new_order_timeout_does_not_generate_another_key(self):
        with patch.object(self.main.requests, "post", side_effect=self.main.requests.Timeout()):
            self.assertEqual(self.pix().status_code, 502)
        self.assertEqual(self.state(), (self.initial_key, None))
        with patch.object(self.main.requests, "post", return_value=self.response()) as create:
            self.assertEqual(self.pix().status_code, 200)
            self.assertEqual(create.call_args.kwargs["headers"]["X-Idempotency-Key"], self.initial_key)

    def test_other_errors_never_change_the_legacy_key(self):
        for response in (self.conflict("another_conflict"), self.conflict(status=400)):
            self.legacy()
            with self.subTest(status=response.status_code), patch.object(
                    self.main.requests, "post", return_value=response) as create:
                self.assertEqual(self.pix().status_code, 502)
                create.assert_called_once()
            self.assertEqual(self.state(), (f"pedido-{self.pedido_id}", None))

    def test_conflict_with_new_key_does_not_rotate_keys_on_each_attempt(self):
        with patch.object(self.main.requests, "post", return_value=self.conflict()) as create:
            self.assertEqual(self.pix().status_code, 502)
            self.assertEqual(self.pix().status_code, 502)
        self.assertEqual(create.call_count, 2)
        self.assertEqual(self.state(), (self.initial_key, None))
        self.assertTrue(all(call.kwargs["headers"]["X-Idempotency-Key"] == self.initial_key
                            for call in create.call_args_list))

    def test_repeated_conflict_after_rotation_stops_without_another_key(self):
        self.legacy()
        with patch.object(self.main.requests, "post", return_value=self.conflict()) as create:
            self.assertEqual(self.pix().status_code, 502)
        self.assertEqual(create.call_count, 2)
        changed_key = create.call_args_list[1].kwargs["headers"]["X-Idempotency-Key"]
        self.assertEqual(self.state(), (changed_key, None))

    def test_concurrent_clicks_share_the_rotated_key_and_existing_pix(self):
        self.legacy()
        response = self.response()
        response.status_code = 200
        with patch.object(self.main.requests, "post", side_effect=[self.conflict(), self.response()]) as create, \
                patch.object(self.main.requests, "get", return_value=response):
            with ThreadPoolExecutor(max_workers=3) as pool:
                results = list(pool.map(lambda _: self.pix().status_code, range(3)))
        self.assertEqual(results, [200, 200, 200])
        self.assertEqual(create.call_count, 2)
        self.assertEqual(self.state()[1], self.order_id)

    def test_wrong_owner_and_paid_order_do_not_call_gateway(self):
        with patch.object(self.main.requests, "post") as create, patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.pix(owner=str(uuid.uuid4())).status_code, 404)
            with self.main.Session() as session:
                session.get(self.main.Pedido, self.pedido_id).status_pagamento = "pago"
                session.commit()
            self.assertEqual(self.pix().status_code, 409)
            create.assert_not_called()
            read.assert_not_called()
        self.assertEqual(self.state(), (self.initial_key, None))


if __name__ == "__main__":
    unittest.main()
