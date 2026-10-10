"""Checkout Pro/Orders com PostgreSQL isolado e Mercado Pago simulado."""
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
from urllib.parse import parse_qs, urlsplit

import psycopg2
from psycopg2 import sql
from fastapi.testclient import TestClient


class CheckoutTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.database = "supbar_checkout_test_" + uuid.uuid4().hex[:12]
        connection = {"host": os.getenv("TEST_DB_HOST", "127.0.0.1"),
                      "port": os.getenv("TEST_DB_PORT", "5432"),
                      "user": os.getenv("TEST_DB_USER", "supbar"),
                      "password": os.getenv("TEST_DB_PASSWORD", "")}
        cls.admin = psycopg2.connect(**connection, dbname="postgres")
        cls.admin.autocommit = True
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(cls.database)))
        cls.environment = patch.dict(os.environ, {
            "DB_HOST": connection["host"], "DB_PORT": str(connection["port"]),
            "DB_USER": connection["user"], "DB_PASSWORD": connection["password"],
            "DB_NAME": cls.database, "BAR_API_KEY": "checkout-local-only",
            "MP_ACCESS_TOKEN": "checkout-local-only", "MP_WEBHOOK_SECRET": "checkout-local-secret",
            "MP_MODO_TESTE": "1", "FRONTEND_URL": "https://supbar-web.onrender.com",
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
        self.owner = str(uuid.uuid4())
        self.order_id = "ORDTST" + uuid.uuid4().hex[:24].upper()
        self.checkout_url = "https://www.mercadopago.com/checkout/v1/redirect?order_id=" + self.order_id
        with self.main.Session() as session:
            customer = self.main.Client(uuid=self.owner)
            session.add(customer)
            session.flush()
            order = self.main.Pedido(client_id=customer.id, total=Decimal("10.00"),
                                    status="criado", status_pagamento="aguardando_pagamento")
            session.add(order)
            session.commit()
            self.pedido_id, self.reference = order.id, order.referencia_checkout
        self.client = TestClient(self.main.app, client=("test-" + uuid.uuid4().hex, 50000))

    def tearDown(self):
        self.client.close()

    def state(self):
        with self.main.Session() as session:
            order = session.get(self.main.Pedido, self.pedido_id)
            return {"reference": order.referencia_checkout, "checkout": order.checkout_iniciado,
                    "external_id": order.id_pagamento_externo, "status": order.status_pagamento,
                    "code": order.codigo_retirada, "paid_at": order.pago_em}

    def change(self, **fields):
        with self.main.Session() as session:
            order = session.get(self.main.Pedido, self.pedido_id)
            for name, value in fields.items():
                setattr(order, name, value)
            session.commit()

    def data(self, **changes):
        return {"id": self.order_id, "external_reference": self.reference,
                "status": "created", "status_detail": "pending", "total_amount": "10.00",
                "total_paid_amount": "0.00", "currency": "BRL", "processing_mode": "manual",
                "checkout_url": self.checkout_url, **changes}

    @staticmethod
    def response(payload, status=200):
        response = Mock(status_code=status)
        response.json.return_value = payload
        return response

    def paid(self, **changes):
        return self.data(status="processed", status_detail="accredited",
                         total_paid_amount="10.00", **changes)

    def checkout(self, owner=None, **extra):
        return self.client.post(f"/pedido/{self.pedido_id}/checkout",
                                json={"uuid_client": owner or self.owner, **extra})

    def confirm(self, owner=None, **extra):
        return self.client.post(f"/pedido/{self.pedido_id}/confirmar-pagamento",
                                json={"uuid_client": owner or self.owner, **extra})

    def headers(self, secret="checkout-local-secret"):
        manifest = f"id:{self.order_id};request-id:req-checkout;ts:1700000000;"
        digest = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
        return {"x-request-id": "req-checkout", "x-signature": f"ts=1700000000,v1={digest}"}

    def notify(self, **overrides):
        options = {"params": {"data.id": self.order_id, "type": "order"},
                   "headers": self.headers(), "json": {"type": "order", "data": {"id": self.order_id}}}
        options.update(overrides)
        return self.client.post("/webhooks/mercadopago", **options)

    def started(self):
        self.change(checkout_iniciado=True, id_pagamento_externo=self.order_id)

    def test_creation_uses_orders_server_price_and_durable_reference(self):
        def create(url, **options):
            self.assertEqual(url, "https://api.mercadopago.com/v1/orders")
            stored = self.state()
            self.assertTrue(stored["checkout"])
            self.assertEqual(stored["reference"], self.reference)
            body = options["json"]
            self.assertEqual(body["total_amount"], "10.00")
            self.assertEqual(body["items"][0]["unit_price"], "10.00")
            self.assertEqual(body["external_reference"], self.reference)
            self.assertEqual(body["processing_mode"], "manual")
            self.assertEqual(body["capture_mode"], "automatic")
            self.assertEqual(body["currency"], "BRL")
            self.assertNotIn("transactions", body)
            self.assertNotIn("payer", body)  # Nenhum APRO ou identidade inventada.
            self.assertEqual(options["headers"]["X-Idempotency-Key"], "checkout-" + self.reference)
            self.assertEqual(options["timeout"], 15)
            config = body["config"]["online"]
            for name in ("success_url", "pending_url", "failure_url"):
                redirect = urlsplit(config[name])
                self.assertEqual(redirect.netloc, "supbar-web.onrender.com")
                self.assertEqual(parse_qs(redirect.query), {"checkout": ["retorno"], "pedido": [str(self.pedido_id)]})
                self.assertEqual(redirect.fragment, "meus-pedidos")
            self.assertNotIn("callback_url", config)  # Notificações são cadastradas na aplicação.
            return self.response(self.data(), status=201)

        with patch.object(self.main.requests, "post", side_effect=create):
            result = self.checkout(total="0.01", status_pagamento="pago", external_reference="forged")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"checkout_url": self.checkout_url})
        self.assertEqual(self.state()["external_id"], self.order_id)
        self.assertEqual(self.state()["status"], "aguardando_pagamento")

    def test_existing_order_reuses_checkout_instead_of_creating_another(self):
        self.started()
        with patch.object(self.main.requests, "post") as create, patch.object(
                self.main.requests, "get", return_value=self.response(self.data())) as read:
            self.assertEqual(self.checkout().json()["checkout_url"], self.checkout_url)
            create.assert_not_called()
            self.assertEqual(read.call_args.args[0], "https://api.mercadopago.com/v1/orders/" + self.order_id)

    def test_concurrent_clicks_create_only_one_order(self):
        with patch.object(self.main.requests, "post", return_value=self.response(self.data(), status=201)) as create, \
                patch.object(self.main.requests, "get", return_value=self.response(self.data())):
            with ThreadPoolExecutor(max_workers=3) as pool:
                results = list(pool.map(lambda _: self.checkout(), range(3)))
        self.assertEqual([result.status_code for result in results], [200, 200, 200])
        create.assert_called_once()
        self.assertEqual(self.state()["external_id"], self.order_id)

    def test_timeout_preserves_reference_and_key_for_next_attempt(self):
        with patch.object(self.main.requests, "post", side_effect=self.main.requests.Timeout()) as create:
            self.assertEqual(self.checkout().status_code, 502)
            first_key = create.call_args.kwargs["headers"]["X-Idempotency-Key"]
        self.assertTrue(self.state()["checkout"])
        self.assertIsNone(self.state()["external_id"])
        with patch.object(self.main.requests, "post", return_value=self.response(self.data(), status=201)) as create:
            self.assertEqual(self.checkout().status_code, 200)
            self.assertEqual(create.call_args.kwargs["headers"]["X-Idempotency-Key"], first_key)

    def test_old_order_gets_reference_before_the_gateway_call(self):
        self.change(referencia_checkout=None, checkout_iniciado=None)

        def create(*args, **options):
            self.reference = self.state()["reference"]
            self.assertEqual(str(uuid.UUID(self.reference)), self.reference)
            self.assertEqual(options["json"]["external_reference"], self.reference)
            return self.response(self.data(), status=201)

        with patch.object(self.main.requests, "post", side_effect=create):
            self.assertEqual(self.checkout().status_code, 200)

    def test_owner_paid_and_invalid_total_are_checked_before_gateway(self):
        with patch.object(self.main.requests, "post") as create, patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.checkout(owner=str(uuid.uuid4())).status_code, 404)
            self.assertEqual(self.confirm(owner=str(uuid.uuid4())).status_code, 404)
            for total in (None, Decimal("0.00"), Decimal("-1.00")):
                self.change(total=total)
                self.assertEqual(self.checkout().status_code, 422)
            self.change(total=Decimal("10.00"), status_pagamento="pago")
            self.assertEqual(self.checkout().status_code, 409)
            create.assert_not_called()
            read.assert_not_called()

    def test_legacy_pix_and_checkout_cannot_be_mixed(self):
        with patch.object(self.main.requests, "post") as create:
            self.change(id_pagamento_externo=self.order_id)
            self.assertEqual(self.checkout().status_code, 409)
            self.change(checkout_iniciado=True, id_pagamento_externo=None)
            result = self.client.post(f"/pedido/{self.pedido_id}/pix", json={"uuid_client": self.owner})
            self.assertEqual(result.status_code, 409)
            create.assert_not_called()

    def test_missing_or_invalid_configuration_never_calls_gateway(self):
        for name, value in (("MP_ACCESS_TOKEN", None), ("FRONTEND_URL", ""),
                ("FRONTEND_URL", "http://supbar-web.onrender.com"),
                ("FRONTEND_URL", "https://supbar-web.onrender.com/?secret=no")):
            with self.subTest(name=name), patch.object(self.main, name, value), \
                    patch.object(self.main.requests, "post") as create:
                self.assertEqual(self.checkout().status_code, 503)
                create.assert_not_called()

    def test_gateway_http_error_does_not_lose_identity(self):
        for status in (400, 401, 409, 429, 503):
            with self.subTest(status=status), patch.object(self.main.requests, "post",
                    return_value=self.response({}, status=status)):
                self.assertEqual(self.checkout().status_code, 502)
                self.assertEqual(self.state()["reference"], self.reference)
                self.assertIsNone(self.state()["external_id"])

    def test_bad_checkout_response_or_redirect_never_reaches_client(self):
        cases = ({"id": None}, {"external_reference": "another-reference"},
                 {"total_amount": "9.99"}, {"currency": "USD"}, {"processing_mode": "automatic"},
                 {"checkout_url": None}, {"checkout_url": "https://evil.example/"},
                 {"checkout_url": "http://www.mercadopago.com/"},
                 {"checkout_url": "https://www.mercadopago.com.evil.example/"},
                 {"checkout_url": "https://user@www.mercadopago.com/"})
        for changes in cases:
            with self.subTest(changes=changes), patch.object(self.main.requests, "post",
                    return_value=self.response(self.data(**changes), status=201)):
                self.assertEqual(self.checkout().status_code, 502)
                self.assertIsNone(self.state()["external_id"])
        malformed = self.response({})
        malformed.json.side_effect = ValueError("bad JSON")
        for response in (malformed, self.response([])):
            with patch.object(self.main.requests, "post", return_value=response):
                self.assertEqual(self.checkout().status_code, 502)

    def test_signed_webhook_alone_approves_and_generates_pickup(self):
        self.started()
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())) as read:
            self.assertEqual(self.notify().status_code, 200)
            self.assertEqual(read.call_args.args[0], "https://api.mercadopago.com/v1/orders/" + self.order_id)
        stored = self.state()
        self.assertEqual(stored["status"], "pago")
        self.assertEqual(str(uuid.UUID(stored["code"])), stored["code"])
        self.assertIsNotNone(stored["paid_at"])

    def test_lowercase_signature_requires_matching_body_and_checks_original_resource(self):
        self.started()
        manifest = f"id:{self.order_id.lower()};request-id:req-checkout;ts:1700000000;"
        digest = hmac.new(b"checkout-local-secret", manifest.encode(), hashlib.sha256).hexdigest()
        headers = {"x-request-id": "req-checkout", "x-signature": f"ts=1700000000,v1={digest}"}
        with patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.notify(headers=headers, json={"type": "order",
                "data": {"id": self.order_id.lower()}}).status_code, 400)
            read.assert_not_called()
        self.assertIsNone(self.state()["code"])
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())) as read:
            self.assertEqual(self.notify(headers=headers).status_code, 200)
            self.assertEqual(read.call_args.args[0], "https://api.mercadopago.com/v1/orders/" + self.order_id)
        self.assertEqual(self.state()["status"], "pago")

    def test_forged_signature_or_changed_body_id_never_calls_gateway(self):
        self.started()
        with patch.object(self.main.requests, "get") as read:
            self.assertEqual(self.notify(headers=self.headers(secret="wrong")).status_code, 401)
            self.assertEqual(self.notify(json={"type": "order", "data": {"id": "OTHER"}}).status_code, 400)
            read.assert_not_called()
        self.assertEqual(self.state()["status"], "aguardando_pagamento")

    def test_pending_gateway_state_overrides_claims_in_webhook_and_return(self):
        self.started()
        with patch.object(self.main.requests, "get", return_value=self.response(self.data())):
            result = self.notify(json={"type": "order", "data": {"id": self.order_id,
                "status": "processed", "total_paid_amount": "10.00"}})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(self.confirm(status="approved", payment_id="forged").json()["status_pagamento"],
                             "aguardando_pagamento")
        self.assertIsNone(self.state()["code"])

    def test_wrong_reference_currency_amount_or_unsettled_payment_never_approves(self):
        self.started()
        cases = ({"external_reference": str(uuid.uuid4())}, {"total_amount": "9.99"},
                 {"total_paid_amount": "9.99"}, {"total_paid_amount": "NaN"},
                 {"currency": "USD"}, {"status_detail": "pending"}, {"status": "created"})
        for changes in cases:
            payload = {**self.paid(), **changes}
            with self.subTest(changes=changes), patch.object(self.main.requests, "get",
                    return_value=self.response(payload)):
                self.assertEqual(self.notify().status_code, 200)
                self.assertEqual(self.confirm().json()["status_pagamento"], "aguardando_pagamento")
                self.assertIsNone(self.state()["code"])

    def test_notification_before_external_id_is_saved_requests_redelivery(self):
        self.change(checkout_iniciado=True)
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())):
            self.assertEqual(self.notify().status_code, 503)
            self.assertIsNone(self.state()["code"])
            self.change(id_pagamento_externo=self.order_id)
            self.assertEqual(self.notify().status_code, 200)
        self.assertEqual(self.state()["status"], "pago")

    def test_different_external_order_cannot_replace_stored_order(self):
        self.started()
        self.change(id_pagamento_externo="ORDOTHER")
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())):
            self.assertTrue(self.notify().json()["ignored"])
        self.assertEqual(self.state()["external_id"], "ORDOTHER")
        self.assertIsNone(self.state()["code"])

    def test_manual_check_recovers_payment_after_invalid_webhook(self):
        self.started()
        self.assertEqual(self.notify(headers=self.headers(secret="wrong")).status_code, 401)
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())):
            self.assertEqual(self.confirm().json()["status_pagamento"], "pago")

    def test_concurrent_webhooks_and_return_keep_one_code_and_one_pickup(self):
        self.started()
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())):
            with ThreadPoolExecutor(max_workers=3) as pool:
                results = [pool.submit(self.notify), pool.submit(self.confirm), pool.submit(self.notify)]
                self.assertEqual([result.result().status_code for result in results], [200, 200, 200])
            original = self.state()
            self.assertEqual(self.notify().status_code, 200)
            self.assertEqual(self.confirm().status_code, 200)
            self.assertEqual(self.state(), original)
            headers = {"X-API-Key": "checkout-local-only"}
            pickup = "/retirada/" + original["code"]
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _: self.client.post(pickup, headers=headers).status_code, range(2)))
            self.assertEqual(sorted(results), [200, 409])
            self.assertEqual(self.notify().status_code, 200)
        self.assertEqual(self.state()["code"], original["code"])
        orders = self.client.get(f"/clientes/{self.owner}/pedidos").json()
        self.assertTrue(orders[0]["checkout_iniciado"])
        self.assertIsNone(orders[0]["codigo_retirada"])

    def test_full_http_flow_uses_menu_price_and_pays_only_via_webhook(self):
        self.owner = self.client.post("/clientes").json()["uuid"]
        item = self.client.post("/cardapio", headers={"X-API-Key": "checkout-local-only"},
            json={"nome": "Água", "preco": "5.00", "tipo": "bebida", "disponivel": True}).json()["id"]
        order = self.client.post("/pedido", json={"uuid_client": self.owner,
            "itens": [{"item_id": item, "quantidade": 2}], "total": "0.01"})
        self.assertEqual(order.status_code, 200)
        self.assertEqual(Decimal(order.json()["total"]), Decimal("10.00"))
        self.pedido_id = order.json()["pedido_id"]
        self.reference = self.state()["reference"]
        with patch.object(self.main.requests, "post", return_value=self.response(self.data(), status=201)):
            self.assertEqual(self.checkout().status_code, 200)
        self.assertEqual(self.state()["status"], "aguardando_pagamento")
        with patch.object(self.main.requests, "get", return_value=self.response(self.paid())):
            self.assertEqual(self.notify().status_code, 200)
        pickup = self.client.get(f"/clientes/{self.owner}/pedidos").json()[0]["codigo_retirada"]
        auth = {"X-API-Key": "checkout-local-only"}
        self.assertEqual(self.client.get("/retirada/" + pickup, headers=auth).status_code, 200)
        self.assertEqual(self.client.post("/retirada/" + pickup, headers=auth).status_code, 200)
        self.assertEqual(self.client.get("/retirada/" + pickup, headers=auth).status_code, 409)


if __name__ == "__main__":
    unittest.main()
