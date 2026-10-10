"""Webhook e consulta simultânea: PostgreSQL isolado e Mercado Pago simulado."""
import hashlib
import hmac
import importlib
import os
import sys
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from unittest.mock import Mock, patch

import psycopg2
from psycopg2 import sql
from fastapi.testclient import TestClient


class WebhookTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.database = "supbar_webhook_test_" + uuid.uuid4().hex[:12]
        cls.admin = psycopg2.connect(host=os.getenv("TEST_DB_HOST", "127.0.0.1"),
            port=os.getenv("TEST_DB_PORT", "5432"), user=os.getenv("TEST_DB_USER", "supbar"),
            password=os.getenv("TEST_DB_PASSWORD", ""), dbname="postgres")
        cls.admin.autocommit = True
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(cls.database)))
        cls.environment = patch.dict(os.environ, {
            "DB_HOST": os.getenv("TEST_DB_HOST", "127.0.0.1"),
            "DB_PORT": os.getenv("TEST_DB_PORT", "5432"),
            "DB_USER": os.getenv("TEST_DB_USER", "supbar"),
            "DB_PASSWORD": os.getenv("TEST_DB_PASSWORD", ""), "DB_NAME": cls.database,
            "BAR_API_KEY": "webhook-local-only", "MP_ACCESS_TOKEN": "webhook-local-only",
            "MP_WEBHOOK_SECRET": "local-webhook-test-only", "MP_MODO_TESTE": "1",
        })
        cls.environment.start()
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
        self.order_id = "ORDTST" + uuid.uuid4().hex[:24].upper()
        self.owner = str(uuid.uuid4())
        with self.main.Session() as session:
            customer = self.main.Client(uuid=self.owner)
            session.add(customer)
            session.flush()
            order = self.main.Pedido(client_id=customer.id, total=Decimal("10.00"),
                status="criado", status_pagamento="aguardando_pagamento",
                id_pagamento_externo=self.order_id)
            session.add(order)
            session.commit()
            self.pedido_id = order.id
        self.client = TestClient(self.main.app, client=("test-" + uuid.uuid4().hex, 50000))

    def tearDown(self):
        self.client.close()

    def headers(self, order_id=None, secret="local-webhook-test-only"):
        manifest = f"id:{order_id or self.order_id};request-id:req-test;ts:1700000000;"
        signature = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
        return {"x-request-id": "req-test", "x-signature": f"ts=1700000000,v1={signature}"}

    def data(self, **changes):
        return {"id": self.order_id, "status": "processed", "status_detail": "accredited",
            "total_amount": "10.00", "external_reference": str(self.pedido_id), **changes}

    def response(self, **changes):
        response = Mock(status_code=200)
        response.json.return_value = self.data(**changes)
        return response

    def notify(self, headers=None, body=None, query=None):
        return self.client.post("/webhooks/mercadopago",
            params={"data.id": self.order_id} if query is None else query,
            headers=self.headers() if headers is None else headers,
            json={"type": "order", "data": {"id": self.order_id}} if body is None else body)

    def confirm(self):
        return self.client.post(f"/pedido/{self.pedido_id}/confirmar-pagamento",
            json={"uuid_client": self.owner})

    def state(self):
        with self.main.Session() as session:
            order = session.get(self.main.Pedido, self.pedido_id)
            return order.status_pagamento, order.codigo_retirada, order.pago_em

    def test_unsigned_or_forged_notifications_never_consult_gateway(self):
        for headers in ({}, self.headers(secret="wrong"),
                {"x-request-id": "req-test", "x-signature": "ts=bad,v1=x"},
                {"x-request-id": "req-test", "x-signature": "ts=1700000000,v1=x"},
                {"x-request-id": "req-test", "x-signature": "ts=1,ts=2,v1=" + "a" * 64}):
            with self.subTest(headers_present=bool(headers)), patch.object(self.main.requests, "get") as read:
                self.assertEqual(self.notify(headers=headers).status_code, 401)
                read.assert_not_called()
        self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_secret_missing_fails_closed_without_gateway(self):
        with patch.object(self.main, "MP_WEBHOOK_SECRET", None), patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.notify().status_code, 503)
            read.assert_not_called()

    def test_duplicate_headers_and_missing_or_duplicate_query_ids_are_rejected(self):
        original = list(self.headers().items())
        with patch.object(self.main.requests, "get") as read:
            for name in ("x-signature", "x-request-id"):
                self.assertEqual(self.notify(headers=original + [(name, self.headers()[name])]).status_code, 401)
            for query in ({}, {"data.id": "OTHER"},
                    [("data.id", self.order_id), ("data.id", self.order_id)]):
                self.assertEqual(self.notify(query=query).status_code, 401)
            read.assert_not_called()

    def test_signature_preserves_order_id_case_and_accepts_header_whitespace(self):
        with patch.object(self.main.requests, "get", return_value=self.response()):
            signature = self.headers()["x-signature"].split("v1=")[1]
            headers = {"x-signature": f" V1 = {signature} , ts = 1700000000 ", "x-request-id": " req-test "}
            self.assertEqual(self.notify(headers=headers).status_code, 200)
        self.assertEqual(self.state()[0], "pago")

    def test_lowercase_signature_still_consults_original_order_id(self):
        headers = self.headers(order_id=self.order_id.lower())
        with patch.object(self.main.requests, "get", return_value=self.response()) as read:
            self.assertEqual(self.notify(headers=headers).status_code, 200)
            self.assertEqual(read.call_args.args[0], "https://api.mercadopago.com/v1/orders/" + self.order_id)
        self.assertEqual(self.state()[0], "pago")
        with patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.notify(headers=self.headers(order_id=self.order_id.lower(), secret="wrong")).status_code, 401)
            read.assert_not_called()

    def test_body_cannot_replace_signed_resource_or_order_type(self):
        with patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.notify(body={"type": "order", "data": {"id": "OTHER"}}).status_code, 400)
            ignored = self.notify(body={"type": "another-event"})
            self.assertEqual(ignored.status_code, 200)
            self.assertTrue(ignored.json()["ignored"])
            read.assert_not_called()

    def test_paid_status_in_body_is_ignored_when_gateway_says_pending(self):
        with patch.object(self.main.requests, "get", return_value=self.response(status="created")):
            self.assertEqual(self.notify(body={"type": "order", "data": {
                "id": self.order_id, "status": "processed", "total_amount": "10.00"}}).status_code, 200)
        self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_wrong_amount_status_and_reference_never_approve_payment(self):
        cases = ({"total_amount": "9.99"}, {"total_amount": "invalid"},
            {"total_amount": "NaN"}, {"status": "created"}, {"external_reference": "999999999"},
            {"external_reference": "not-a-number"}, {"external_reference": ""})
        for changes in cases:
            with self.subTest(changes=changes), patch.object(self.main.requests, "get", return_value=self.response(**changes)):
                self.assertEqual(self.notify().status_code, 200)
                self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_gateway_timeout_or_http_error_is_retryable_and_never_approves(self):
        with patch.object(self.main.requests, "get", side_effect=self.main.requests.Timeout()):
            self.assertEqual(self.notify().status_code, 502)
        for status in (401, 404, 429, 503):
            with self.subTest(status=status), patch.object(self.main.requests, "get", return_value=Mock(status_code=status)):
                self.assertEqual(self.notify().status_code, 502)
        self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_invalid_gateway_response_or_different_id_never_approves(self):
        responses = [self.response(id="OTHER"), Mock(status_code=200)]
        responses[-1].json.side_effect = ValueError("invalid JSON")
        for payload in ([], {}, {"id": None}):
            response = Mock(status_code=200)
            response.json.return_value = payload
            responses.append(response)
        for response in responses:
            with self.subTest(response_valid=False), patch.object(self.main.requests, "get", return_value=response):
                self.assertEqual(self.notify().status_code, 502)
        self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_event_before_external_id_is_saved_requests_redelivery(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = None
            session.commit()
        with patch.object(self.main.requests, "get", return_value=self.response()):
            self.assertEqual(self.notify().status_code, 503)
            self.assertEqual(self.state()[0], "aguardando_pagamento")
            with self.main.Session() as session:
                session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = self.order_id
                session.commit()
            self.assertEqual(self.notify().status_code, 200)
        self.assertEqual(self.state()[0], "pago")

    def test_old_external_order_is_ignored_instead_of_replacing_current_order(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = "ORD_OTHER"
            session.commit()
        with patch.object(self.main.requests, "get", return_value=self.response()):
            result = self.notify()
            self.assertEqual(result.status_code, 200)
            self.assertTrue(result.json()["ignored"])
        self.assertEqual(self.state()[0], "aguardando_pagamento")

    def test_webhook_and_automatic_consultation_share_one_pickup_code(self):
        with patch.object(self.main.requests, "get", return_value=self.response()):
            with ThreadPoolExecutor(max_workers=3) as pool:
                futures = [pool.submit(self.notify), pool.submit(self.confirm), pool.submit(self.notify)]
                self.assertEqual([future.result().status_code for future in futures], [200, 200, 200])
            original = self.state()
            self.assertEqual(original[0], "pago")
            self.assertIsNotNone(original[1])
            self.assertIsNotNone(original[2])
            self.assertEqual(self.notify().status_code, 200)
            self.assertEqual(self.confirm().status_code, 200)
            self.assertEqual(self.state(), original)

    def test_signed_webhook_alone_confirms_payment_and_pickup_has_single_use(self):
        with patch.object(self.main.requests, "get", return_value=self.response()):
            self.assertEqual(self.notify().status_code, 200)
            original = self.state()
            self.assertEqual(original[0], "pago")
            pickup = "/retirada/" + original[1]
            auth = {"X-API-Key": "webhook-local-only"}
            self.assertEqual(self.client.post(pickup, headers=auth).status_code, 200)
            self.assertEqual(self.client.post(pickup, headers=auth).status_code, 409)
            self.assertEqual(self.notify().status_code, 200)
        self.assertEqual(self.state(), original)
        orders = self.client.get(f"/clientes/{self.owner}/pedidos").json()
        self.assertIsNone(orders[0]["codigo_retirada"])

    def test_hmac_rejection_log_does_not_reveal_secret_or_signature(self):
        headers = self.headers(secret="wrong")
        with self.assertLogs("src.webhook", level="WARNING") as logs:
            self.assertEqual(self.notify(headers=headers).status_code, 401)
        output = "\n".join(logs.output)
        self.assertIn("motivo=HMAC_divergente", output)
        self.assertNotIn("local-webhook-test-only", output)
        self.assertNotIn(headers["x-signature"], output)
        self.assertNotIn(headers["x-signature"].split("v1=")[1], output)

    def test_consultation_still_works_when_webhook_signature_fails(self):
        self.assertEqual(self.notify(headers=self.headers(secret="wrong")).status_code, 401)
        with patch.object(self.main.requests, "get", return_value=self.response()):
            self.assertEqual(self.confirm().json()["status_pagamento"], "pago")
        self.assertEqual(self.state()[0], "pago")


if __name__ == "__main__":
    unittest.main()
