"""Estoque e cancelamento Pix: gateway simulado, SQLite ou PostgreSQL local.

python -m unittest discover -s tests -p test_estoque.py -v
ESTOQUE_TEST_POSTGRES=1 usa SOMENTE o PostgreSQL descartável na porta 55442.
Nunca usa as credenciais de produção. Execute cada arquivo de testes isolado.
"""
import importlib
import os
import sys
import types
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import (Base, Cardapio, Client, ComponenteCombo, ItemPedido,
                           MovimentoEstoque, Pedido, TentativaPagamento)


class EstoqueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "MP_ACCESS_TOKEN": "unit-only",
            "MP_PUBLIC_KEY": "TEST-public-only", "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        })
        cls.env.start()
        cls.postgres = os.getenv("ESTOQUE_TEST_POSTGRES") == "1"
        cls.engine = (create_engine("postgresql+psycopg2://postgres:estoque-local-only@127.0.0.1:55442/supbar_stock_test")
            if cls.postgres else create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.checkout = importlib.import_module("src.services.checkout")
        cls.reconciler = importlib.import_module("src.services.conciliacao_estoque")
        from src.limites import limiter
        from src.routers.checkout import router as payments
        from src.routers.cliente import router as customers
        from src.routers.estoque import router as stock
        from src.routers.dono import router as owner
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        for router in (payments, customers, stock, owner):
            cls.app.include_router(router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.owner = str(uuid.uuid4())
        self.headers = {"X-API-Key": "owner-unit-only"}
        with self.Session() as session:
            session.add(Client(uuid=self.owner))
            session.add_all([
                Cardapio(id=1, nome="Água", tipo="Bebidas", preco=Decimal("2.50"), disponivel=True, estoque_quantidade=50),
                Cardapio(id=2, nome="Vodka", tipo="Bebidas", preco=Decimal("10.00"), disponivel=True, estoque_quantidade=10),
                Cardapio(id=3, nome="Energético", tipo="Bebidas", preco=Decimal("5.00"), disponivel=True, estoque_quantidade=12),
                Cardapio(id=4, nome="Combo", tipo="Combos", preco=Decimal("18.00"), disponivel=True),
                Cardapio(id=5, nome="Legado", tipo="Outros", preco=Decimal("1.00"), disponivel=True),
            ])
            session.flush()
            session.add_all([ComponenteCombo(combo_id=4, componente_id=2, quantidade=1),
                             ComponenteCombo(combo_id=4, componente_id=3, quantidade=2)])
            session.commit()
        self.client = TestClient(self.app, client=(uuid.uuid4().hex, 50000))
        self.provider_post = patch.object(self.checkout.requests, "post")
        self.post = self.provider_post.start()
        self.post.side_effect = lambda *a, **kw: Mock(status_code=201, json=lambda: self.order_from_post(kw))
        self.provider_get = patch.object(self.reconciler, "consultar_order", side_effect=AssertionError("GET não previsto"))
        self.get = self.provider_get.start()

    def tearDown(self):
        self.provider_get.stop()
        self.provider_post.stop()
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def create(self, items=None):
        response = self.client.post("/pedido", json={"uuid_client": self.owner, "itens": items or [{"item_id": 1, "quantidade": 1}]})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["pedido_id"]

    def body(self, key=None, method="pix"):
        body = {"uuid_client": self.owner, "tentativa_id": key or str(uuid.uuid4()), "metodo": method,
                "payer": {"email": "buyer@example.test", "identification": {"type": "CPF", "number": "12345678909"}}}
        if method != "pix":
            body.update(token="unit-card-token", payment_method_id="visa", installments=1)
        return body

    def pay(self, order, body=None):
        return self.client.post(f"/pedido/{order}/pagamento", json=body or self.body())

    def order_from_post(self, kw):
        body = kw["json"]
        return {"id": "ORD" + kw["headers"]["X-Idempotency-Key"].replace("-", ""),
                "external_reference": body["external_reference"], "total_amount": body["total_amount"],
                "created_date": datetime.now(timezone.utc).isoformat(), "status": "action_required",
                "status_detail": "waiting_transfer", "transactions": {"payments": [{"payment_method": {"id": body["transactions"]["payments"][0]["payment_method"]["id"], "qr_code": "PIX-UNIT-ONLY"}}]}}

    def provider_order(self, key, status="action_required", **changes):
        with self.Session() as session:
            attempt = session.get(TentativaPagamento, key)
            order = session.get(Pedido, attempt.pedido_id)
            result = {"id": attempt.order_id or "ORD" + key.replace("-", ""),
                "external_reference": self.checkout.referencia(attempt), "total_amount": str(order.total),
                "status": status, "status_detail": "accredited" if status == "processed" else "waiting_transfer"}
        result.update(changes)
        return result

    def balances(self, item_id=1):
        with self.Session() as session:
            item = session.get(Cardapio, item_id)
            return item.estoque_quantidade, item.estoque_reservado, item.estoque_versao

    def terminal(self, key, status):
        self.checkout.receber_order_transparente(self.provider_order(key, status))

    def expire(self, key):
        with self.Session() as session:
            session.get(TentativaPagamento, key).pix_limite_em = datetime.now(timezone.utc) - timedelta(seconds=1)
            session.commit()

    def test_order_creation_does_not_reserve_but_payment_does_before_external_post(self):
        order = self.create()
        self.assertEqual(self.balances()[:2], (50, 0))
        def provider(*args, **kw):
            self.assertEqual(self.balances()[:2], (50, 1))
            return Mock(status_code=201, json=lambda: self.order_from_post(kw))
        self.post.side_effect = provider
        self.assertEqual(self.pay(order).status_code, 200)
        self.assertEqual(self.balances()[:2], (50, 1))

    def test_public_stock_only_exposes_badges_at_twenty_and_sold_out(self):
        rows = {p["id"]: p for p in self.client.get("/cardapio").json()}
        self.assertFalse(rows[1]["estoque_baixo"])
        self.assertTrue(rows[4]["estoque_baixo"])
        for row in rows.values():
            for secret in ("quantidade", "reservado", "livre", "componentes", "estoque_quantidade", "estoque_reservado"):
                self.assertNotIn(secret, row)
        for quantity, low, sold in [(21, False, False), (20, True, False), (1, True, False), (0, False, True)]:
            with self.Session() as session:
                session.get(Cardapio, 1).estoque_quantidade = quantity
                session.commit()
            row = next(p for p in self.client.get("/cardapio").json() if p["id"] == 1)
            self.assertEqual((row["estoque_baixo"], row["esgotado"]), (low, sold))

    def test_combo_and_standalone_share_stock_and_repeated_payment_does_not_reserve_twice(self):
        order = self.create([{"item_id": 4, "quantidade": 2}, {"item_id": 3, "quantidade": 3}])
        body = self.body()
        first = self.pay(order, body)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(self.balances(2)[:2], (10, 2))
        self.assertEqual(self.balances(3)[:2], (12, 7))
        self.assertEqual(self.pay(order, body).status_code, 200)
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.balances(3)[:2], (12, 7))
        self.terminal(body["tentativa_id"], "processed")
        self.terminal(body["tentativa_id"], "processed")
        self.assertEqual(self.balances(2)[:2], (8, 0))
        self.assertEqual(self.balances(3)[:2], (5, 0))
        with self.Session() as session:
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="venda").count(), 2)
            self.assertTrue(session.get(Pedido, order).codigo_retirada)

    def test_shared_demand_is_atomic_and_duplicate_lines_cannot_oversell(self):
        for items in ([{"item_id": 4, "quantidade": 5}, {"item_id": 3, "quantidade": 3}],
                      [{"item_id": 3, "quantidade": 7}, {"item_id": 3, "quantidade": 3}]):
            # The first overflows 12; the second is valid and consumes 10.
            response = self.client.post("/pedido", json={"uuid_client": self.owner, "itens": items})
            if items[0]["item_id"] == 4:
                self.assertEqual(response.status_code, 409)
            else:
                self.assertEqual(response.status_code, 200)
                self.assertEqual(self.pay(response.json()["pedido_id"]).status_code, 200)
        self.assertEqual(self.balances(2)[:2], (10, 0))
        self.assertEqual(self.balances(3)[:2], (12, 10))
        order = self.create([{"item_id": 4, "quantidade": 1}])
        self.assertEqual(self.pay(order).status_code, 200)
        self.assertEqual(self.balances(3)[:2], (12, 12))
        self.assertEqual(self.client.post("/pedido", json={"uuid_client": self.owner, "itens": [{"item_id": 3, "quantidade": 1}]}).status_code, 409)

    def test_stock_is_checked_again_at_payment_without_creating_charge(self):
        with self.Session() as session:
            session.get(Cardapio, 1).estoque_quantidade = 1
            session.commit()
        first, second = self.create(), self.create()
        self.assertEqual(self.pay(first).status_code, 200)
        self.assertEqual(self.pay(second).status_code, 409)
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.balances()[:2], (1, 1))

    def test_failure_releases_once_and_allows_new_attempt(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        self.terminal(body["tentativa_id"], "failed")
        self.terminal(body["tentativa_id"], "failed")
        self.assertEqual(self.balances()[:2], (50, 0))
        with self.Session() as session:
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="liberacao").count(), 1)
        self.assertEqual(self.pay(order).status_code, 200)
        self.assertEqual(self.balances()[:2], (50, 1))

    def test_timeout_keeps_reserve_and_webhook_recovers_it_once(self):
        order, body = self.create(), self.body()
        self.post.side_effect = self.checkout.requests.Timeout()
        self.assertEqual(self.pay(order, body).json()["status"], "incerto")
        self.assertEqual(self.balances()[:2], (50, 1))
        self.assertEqual(self.pay(order).status_code, 409)
        self.terminal(body["tentativa_id"], "processed")
        self.terminal(body["tentativa_id"], "processed")
        self.assertEqual(self.balances()[:2], (49, 0))

    def test_validation_error_releases_but_uncertain_retry_does_not(self):
        order, body = self.create(), self.body()
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay(order, body).status_code, 422)
        self.assertEqual(self.balances()[:2], (50, 0))
        body = self.body()
        self.post.side_effect = self.checkout.requests.Timeout()
        self.pay(order, body)
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay(order, body).status_code, 502)
        self.assertEqual(self.balances()[:2], (50, 1))

    def test_six_minutes_start_after_pix_generation_and_do_not_restart_on_reload(self):
        order, body = self.create(), self.body()
        before = datetime.now(timezone.utc)
        response = self.pay(order, body)
        deadline = datetime.fromisoformat(response.json()["pix_limite_em"])
        self.assertTrue(before + timedelta(minutes=5, seconds=59) <= deadline <= datetime.now(timezone.utc) + timedelta(minutes=6))
        self.assertEqual(self.post.call_args.kwargs["json"]["transactions"]["payments"][0]["expiration_time"], "PT30M")
        reloaded = self.client.post(f"/pedido/{order}/pagamento/status", json={"uuid_client": self.owner})
        self.assertEqual(datetime.fromisoformat(reloaded.json()["pix_limite_em"]), deadline)
        self.expire(body["tentativa_id"])
        status = self.client.post(f"/pedido/{order}/pagamento/status", json={"uuid_client": self.owner}).json()
        self.assertIsNone(status["qr_code"])
        self.assertEqual(status["status"], "pendente")
        self.assertEqual(self.balances()[:2], (50, 1))

    def test_card_does_not_receive_pix_deadline(self):
        order = self.create()
        response = self.pay(order, self.body(method="cartao"))
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("pix_limite_em", response.json())
        self.assertNotIn("expiration_time", self.post.call_args.kwargs["json"]["transactions"]["payments"][0])

    def test_provider_status_without_qr_preserves_code_and_original_deadline(self):
        order, body = self.create(), self.body()
        first = self.pay(order, body).json()
        with patch.object(self.checkout, "consultar_order", return_value=self.provider_order(body["tentativa_id"])):
            response = self.client.post(f"/pedido/{order}/pagamento/status", json={"uuid_client": self.owner, "atualizar": True})
        self.assertEqual(response.json()["qr_code"], first["qr_code"])
        self.assertEqual(response.json()["pix_limite_em"], first["pix_limite_em"])

    def test_expired_pix_cancel_then_confirmed_get_releases_reserve(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        self.get.side_effect = [self.provider_order(key), self.provider_order(key, "canceled")]
        self.post.reset_mock()
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=200)
        result = self.reconciler.conciliar_tentativa(key, self.provider_order(key)["id"])
        self.assertEqual(result["estado"], "recusado")
        self.assertEqual(self.balances()[:2], (50, 0))
        args = self.post.call_args
        self.assertTrue(args.args[0].endswith("/cancel"))
        self.assertNotIn("json", args.kwargs)
        self.assertTrue(args.kwargs["headers"]["X-Idempotency-Key"])
        self.get.side_effect = None
        self.get.return_value = self.provider_order(key, "canceled")
        self.reconciler.conciliar_tentativa(key, self.provider_order(key)["id"])
        self.assertEqual(self.post.call_count, 1)

    def test_payment_racing_with_cancellation_is_sale_not_stock_return(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        self.get.side_effect = [self.provider_order(key), self.provider_order(key, "processed")]
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=409)
        self.reconciler.conciliar_tentativa(key, self.provider_order(key)["id"])
        self.assertEqual(self.balances()[:2], (49, 0))
        with self.Session() as session:
            self.assertEqual(session.get(Pedido, order).status_pagamento, "pago")
            self.assertEqual(session.query(MovimentoEstoque).filter_by(motivo="liberacao").count(), 0)

    def test_cancellation_timeout_or_unconfirmed_status_never_returns_stock(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        self.get.side_effect = None
        self.get.return_value = self.provider_order(key)
        self.post.side_effect = self.checkout.requests.Timeout()
        self.reconciler.conciliar_tentativa(key, self.provider_order(key)["id"])
        self.assertEqual(self.balances()[:2], (50, 1))
        with self.Session() as session:
            self.assertEqual(session.get(TentativaPagamento, key).estado, "pendente")

    def test_manual_status_after_expiry_also_requests_cancellation(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        self.get.side_effect = [self.provider_order(key), self.provider_order(key, "canceled")]
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=200)
        response = self.client.post(f"/pedido/{order}/pagamento/status", json={"uuid_client": self.owner, "atualizar": True})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "recusado")
        self.assertEqual(self.balances()[:2], (50, 0))

    def test_background_reconciliation_cancels_without_browser(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        self.get.side_effect = [self.provider_order(key), self.provider_order(key, "canceled")]
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=200)
        self.reconciler.conciliar_pendentes()
        self.assertEqual(self.balances()[:2], (50, 0))

    def test_known_pending_before_deadline_is_not_canceled(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.post.reset_mock()
        self.get.side_effect = None
        self.get.return_value = self.provider_order(key)
        self.reconciler.conciliar_tentativa(key, self.provider_order(key)["id"])
        self.post.assert_not_called()
        self.assertEqual(self.balances()[:2], (50, 1))

    def test_paid_after_final_release_cannot_issue_pickup_without_reconciliation(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.terminal(key, "canceled")
        from fastapi import HTTPException
        with self.assertRaises(HTTPException):
            self.terminal(key, "processed")
        with self.Session() as session:
            self.assertIsNone(session.get(Pedido, order).codigo_retirada)
            self.assertEqual(session.get(TentativaPagamento, key).estoque_estado, "liberado")
        self.assertEqual(self.balances()[:2], (50, 0))

    def test_stale_pending_response_does_not_reopen_released_attempt(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        stale = self.provider_order(key)
        self.terminal(key, "canceled")
        self.checkout.receber_order_transparente(stale)
        with self.Session() as session:
            attempt = session.get(TentativaPagamento, key)
            self.assertEqual(attempt.estado, "recusado")
            self.assertEqual(attempt.estoque_estado, "liberado")
        self.assertEqual(self.balances()[:2], (50, 0))

    def test_different_order_or_amount_cannot_be_linked_or_canceled(self):
        order, body = self.create(), self.body()
        self.pay(order, body)
        key = body["tentativa_id"]
        self.expire(key)
        for bad in ({"external_reference": "foreign"}, {"total_amount": "0.01"}):
            self.get.side_effect = None
            self.get.return_value = self.provider_order(key, **bad)
            self.post.reset_mock()
            response = self.client.post("/dono/estoque/conciliar", headers=self.headers, json={"tentativa_id": key, "order_id": self.provider_order(key)["id"]})
            self.assertEqual(response.status_code, 502)
            self.post.assert_not_called()
            self.assertEqual(self.balances()[:2], (50, 1))

    def test_owner_count_uses_version_and_cannot_drop_below_reserved(self):
        order, body = self.create(), self.body()
        _, _, old_version = self.balances()
        self.pay(order, body)
        stale = self.client.post("/dono/estoque/1/quantidade", headers=self.headers, json={"quantidade": 100, "versao": old_version, "motivo": "Reposição"})
        self.assertEqual(stale.status_code, 409)
        version = self.balances()[2]
        self.assertEqual(self.client.post("/dono/estoque/1/quantidade", headers=self.headers, json={"quantidade": 0, "versao": version, "motivo": "Contagem"}).status_code, 409)
        self.assertEqual(self.client.post("/dono/estoque/1/quantidade", headers=self.headers, json={"quantidade": 100, "versao": version, "motivo": "Reposição"}).status_code, 200)
        self.assertEqual(self.balances()[:2], (100, 1))

    def test_recipe_change_keeps_original_reserved_component_snapshot(self):
        order, body = self.create([{"item_id": 4, "quantidade": 1}]), self.body()
        self.pay(order, body)
        response = self.client.post("/dono/estoque/4/composicao", headers=self.headers, json={"versao": 0, "componentes": [{"item_id": 1, "quantidade": 3}]})
        self.assertEqual(response.status_code, 200, response.text)
        self.terminal(body["tentativa_id"], "processed")
        self.assertEqual(self.balances(1)[:2], (50, 0))
        self.assertEqual(self.balances(2)[:2], (9, 0))
        self.assertEqual(self.balances(3)[:2], (10, 0))

    def test_nested_or_repeated_or_uncontrolled_components_are_rejected(self):
        for components in ([{"item_id": 4, "quantidade": 1}], [{"item_id": 5, "quantidade": 1}],
                [{"item_id": 1, "quantidade": 1}] * 2, []):
            response = self.client.post("/dono/estoque/4/composicao", headers=self.headers, json={"versao": 0, "componentes": components})
            self.assertEqual(response.status_code, 422, response.text)

    def test_pausing_or_deleting_component_sells_out_combo_without_releasing_reserved(self):
        order, body = self.create([{"item_id": 4, "quantidade": 1}]), self.body()
        self.pay(order, body)
        with self.Session() as session:
            session.get(Cardapio, 3).excluido = True
            session.commit()
        combo = next(p for p in self.client.get("/cardapio").json() if p["id"] == 4)
        self.assertTrue(combo["esgotado"])
        self.terminal(body["tentativa_id"], "processed")
        self.assertEqual(self.balances(3)[:2], (10, 0))

    def test_initial_activation_is_blocked_by_uncontrolled_or_unknown_payment(self):
        order = self.create([{"item_id": 5, "quantidade": 1}])
        body = self.body()
        self.post.side_effect = self.checkout.requests.Timeout()
        self.pay(order, body)
        response = self.client.post("/dono/estoque/5/quantidade", headers=self.headers, json={"quantidade": 100, "versao": 0, "motivo": "Carga inicial"})
        self.assertEqual(response.status_code, 409)
        self.assertIn(str(order), response.json()["detail"])
        self.terminal(body["tentativa_id"], "failed")
        self.assertEqual(self.client.post("/dono/estoque/5/quantidade", headers=self.headers, json={"quantidade": 100, "versao": 0, "motivo": "Carga inicial"}).status_code, 200)

    def test_owner_only_endpoints_and_quantity_validation(self):
        for path in ("", "/movimentos", "/pendencias"):
            self.assertIn(self.client.get(f"/dono/estoque{path}").status_code, (401, 403))
            self.assertEqual(self.client.get(f"/dono/estoque{path}", headers={"X-API-Key": "bar-unit-only"}).status_code, 401)
            response = self.client.get(f"/dono/estoque{path}", headers=self.headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["cache-control"], "no-store")
        for value in (-1, 1.5, True, "10", 1000001):
            self.assertEqual(self.client.post("/dono/estoque/1/quantidade", headers=self.headers, json={"quantidade": value, "versao": 0, "motivo": "Contagem"}).status_code, 422)

    def test_inventory_ledger_is_paginated_and_no_payer_data_is_exposed(self):
        for _ in range(3):
            order, body = self.create(), self.body()
            self.pay(order, body)
            self.terminal(body["tentativa_id"], "processed")
        first = self.client.get("/dono/estoque/movimentos?limite=2", headers=self.headers).json()
        second = self.client.get(f"/dono/estoque/movimentos?limite=2&antes_de={first['proximo_cursor']}", headers=self.headers).json()
        self.assertEqual(len(first["registros"]), 2)
        self.assertTrue(set(item["id"] for item in first["registros"]).isdisjoint(item["id"] for item in second["registros"]))
        self.assertNotIn("buyer@example.test", str(first))
        self.assertNotIn("12345678909", str(first))

    def test_new_legacy_charges_are_blocked_to_prevent_reservation_bypass(self):
        order = self.create()
        for suffix in ("pix", "checkout"):
            response = self.client.post(f"/pedido/{order}/{suffix}", json={"uuid_client": self.owner})
            self.assertEqual(response.status_code, 409)
        self.post.assert_not_called()

    def seed_movements(self):
        with self.Session() as session:
            for index in range(27):
                session.add(MovimentoEstoque(produto_id=2, produto_nome="Vodka",
                    motivo="reserva", saldo_delta=0, reserva_delta=1,
                    saldo_apos=10, reservado_apos=1))
            for kind in ("venda", "liberacao", "contagem_dono", "composicao_dono"):
                session.add(MovimentoEstoque(produto_id=1, produto_nome="ÁGUA 100%_especial",
                    motivo=kind, saldo_delta=0, reserva_delta=0,
                    saldo_apos=50, reservado_apos=0))
            session.commit()

    def test_history_type_filter_queries_beyond_the_first_page(self):
        self.seed_movements()
        response = self.client.get("/dono/estoque/movimentos?tipo=reserva&limite=2", headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        first = response.json()
        self.assertEqual(len(first["registros"]), 2)
        self.assertTrue(all(row["motivo"] == "reserva" for row in first["registros"]))
        second = self.client.get(f"/dono/estoque/movimentos?tipo=reserva&limite=2&antes_de={first['proximo_cursor']}", headers=self.headers).json()
        self.assertEqual(len(second["registros"]), 2)
        self.assertTrue(all(row["motivo"] == "reserva" for row in second["registros"]))
        self.assertTrue(set(row["id"] for row in first["registros"]).isdisjoint(row["id"] for row in second["registros"]))

    @unittest.skipUnless(os.getenv("ESTOQUE_TEST_POSTGRES") == "1", "Busca usa translate do PostgreSQL")
    def test_history_product_search_ignores_accents_and_combines_type_and_cursor(self):
        self.seed_movements()
        for text in ("agua", "ÁGUA", "  aGuA  ", "A\u0301gua"):
            response = self.client.get("/dono/estoque/movimentos", params={"produto": text, "tipo": "venda"}, headers=self.headers)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual([row["motivo"] for row in response.json()["registros"]], ["venda"])
        first = self.client.get("/dono/estoque/movimentos?produto=AGUA&limite=2", headers=self.headers).json()
        second = self.client.get(f"/dono/estoque/movimentos?produto=AGUA&limite=2&antes_de={first['proximo_cursor']}", headers=self.headers).json()
        self.assertEqual(len(first["registros"]), 2)
        self.assertEqual(len(second["registros"]), 2)
        self.assertTrue(set(row["id"] for row in first["registros"]).isdisjoint(row["id"] for row in second["registros"]))
        self.assertTrue(all("ÁGUA" in row["produto"] for row in second["registros"]))

    @unittest.skipUnless(os.getenv("ESTOQUE_TEST_POSTGRES") == "1", "Busca usa translate do PostgreSQL")
    def test_history_search_escapes_literal_wildcards_and_empty_results(self):
        self.seed_movements()
        for text in ("%_", "100%_", "especial"):
            response = self.client.get("/dono/estoque/movimentos", params={"produto": text}, headers=self.headers)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(len(response.json()["registros"]), 4)
        response = self.client.get("/dono/estoque/movimentos", params={"produto": "não existe"}, headers=self.headers)
        self.assertEqual(response.json(), {"registros": [], "proximo_cursor": None})

    def test_history_filters_validate_input_and_remain_owner_only(self):
        for params in ({"tipo": "nao-existe"}, {"produto": "x" * 101}, {"antes_de": "0"}):
            self.assertEqual(self.client.get("/dono/estoque/movimentos", params=params, headers=self.headers).status_code, 422)
        self.assertEqual(self.client.get("/dono/estoque/movimentos?tipo=venda&produto=agua", headers={"X-API-Key": "bar-unit-only"}).status_code, 401)

    @unittest.skipUnless(os.getenv("ESTOQUE_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável local")
    def test_concurrent_last_unit_only_one_order_can_start_payment(self):
        with self.Session() as session:
            session.get(Cardapio, 1).estoque_quantidade = 1
            session.commit()
        orders = [self.create(), self.create(), self.create()]
        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(lambda order: self.pay(order).status_code, orders))
        self.assertEqual(sorted(results), [200, 409, 409])
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.balances()[:2], (1, 1))

    @unittest.skipUnless(os.getenv("ESTOQUE_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável local")
    def test_concurrent_webhooks_cannot_double_sell_components(self):
        order, body = self.create([{"item_id": 4, "quantidade": 1}]), self.body()
        self.pay(order, body)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda _: self.terminal(body["tentativa_id"], "processed"), range(4)))
        self.assertEqual(self.balances(2)[:2], (9, 0))
        self.assertEqual(self.balances(3)[:2], (10, 0))

    @unittest.skipUnless(os.getenv("ESTOQUE_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável local")
    def test_migration_preserves_old_rows_and_repeated_initialization(self):
        order = self.create()
        from sqlalchemy import text
        with self.engine.begin() as connection:
            connection.execute(text("DROP TABLE movimentos_estoque, componentes_combo"))
            connection.execute(text("ALTER TABLE cardapio DROP COLUMN estoque_quantidade, DROP COLUMN estoque_reservado, DROP COLUMN estoque_versao"))
            connection.execute(text("ALTER TABLE tentativas_pagamento DROP COLUMN estoque_reserva, DROP COLUMN estoque_estado, DROP COLUMN estoque_revisado_em, DROP COLUMN pix_limite_em"))
        config = importlib.import_module("src.config")
        with patch.multiple(config, DB_USER="postgres", DB_PASSWORD="estoque-local-only", DB_HOST="127.0.0.1", DB_PORT="55442", DB_NAME="supbar_stock_test"):
            spec = importlib.util.spec_from_file_location("stock_test_real_database", "src/database.py")
            database = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(database)
            try:
                with ThreadPoolExecutor(max_workers=2) as pool:
                    list(pool.map(lambda _: database.inicializar_banco(), range(2)))
                database.inicializar_banco()
            finally:
                database.engine.dispose()
        with self.Session() as session:
            self.assertEqual(session.get(Pedido, order).total, Decimal("2.50"))
            self.assertEqual(session.get(Cardapio, 1).nome, "Água")
            self.assertIsNone(session.get(Cardapio, 1).estoque_quantidade)
            self.assertEqual(session.get(Cardapio, 1).estoque_reservado, 0)


if __name__ == "__main__":
    unittest.main()
