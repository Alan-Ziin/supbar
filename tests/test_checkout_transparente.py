"""Contrato do checkout com gateway simulado e banco isolado em memória.

python -m unittest discover -s tests -p test_checkout_transparente.py -v
"""
import hashlib
import hmac
import importlib
import json
import os
import socket
import sys
import threading
import types
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import requests

from models.models import (Base, Cardapio, Client, ItemPedido, MovimentoEstoque,
                           Pedido, TentativaPagamento)


class CheckoutTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "unit-only", "FRONTEND_URL": "https://checkout.example.test",
            "MP_ACCESS_TOKEN": "unit-only", "MP_PUBLIC_KEY": "TEST-public-only",
            "MP_WEBHOOK_SECRET": "unit-webhook", "MP_APPLE_PAY_ENABLED": "0",
        })
        cls.env.start()
        cls.postgres = os.getenv("CHECKOUT_TEST_POSTGRES") == "1"
        cls.engine = (create_engine("postgresql+psycopg2://postgres:unit-local-only@127.0.0.1:55439/supbar_checkout_test") if cls.postgres else
                      create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.service = importlib.import_module("src.services.checkout")
        cls.legacy = importlib.import_module("src.services.pagamentos")
        cls.config = importlib.import_module("src.config")
        from src.routers.checkout import router
        from src.routers.webhook import router as webhook
        from src.routers.cliente import router as cliente
        from src.limites import limiter
        app = FastAPI()
        app.state.limiter = limiter
        app.include_router(router)
        app.include_router(webhook)
        app.include_router(cliente)
        cls.app = app

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.owner = str(uuid.uuid4())
        self.key = str(uuid.uuid4())
        with self.Session() as session:
            client = Client(uuid=self.owner)
            session.add(client)
            session.flush()
            pedido = Pedido(client_id=client.id, total=Decimal("12.50"), status="criado",
                            status_pagamento="aguardando_pagamento")
            session.add(pedido)
            session.commit()
            self.pedido_id = pedido.id
        self.client = TestClient(self.app, client=(uuid.uuid4().hex, 50000))
        self.gateway = patch.object(self.service.requests, "post")
        self.post = self.gateway.start()
        self.post.side_effect = lambda *a, **kw: Mock(status_code=201, json=lambda: self.order())

    def tearDown(self):
        self.gateway.stop()
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def body(self, **changes):
        result = {"uuid_client": self.owner, "tentativa_id": self.key, "metodo": "pix",
                  "payer": {"email": "buyer@example.test", "identification": {"type": "CPF", "number": "12345678909"}}}
        result.update(changes)
        return result

    def order(self, status="processed", detail="accredited", **changes):
        result = {"id": "ORDUNIT01", "total_amount": "12.50", "status": status,
                  "status_detail": detail, "external_reference": f"supbar-{self.pedido_id}-{self.key}",
                  "transactions": {"payments": [{"payment_method": {"id": "pix", "qr_code": "PIX-UNIT-ONLY"}}]}}
        result.update(changes)
        return result

    def pay(self, **changes):
        return self.client.post(f"/pedido/{self.pedido_id}/pagamento", json=self.body(**changes))

    def status(self, **changes):
        return self.client.post(f"/pedido/{self.pedido_id}/pagamento/status",
                                json={"uuid_client": self.owner, **changes})

    def test_pix_total_from_database_and_private_data_not_returned(self):
        response = self.pay()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "pago")
        sent = self.post.call_args.kwargs
        self.assertEqual(sent["json"]["total_amount"], "12.50")
        self.assertEqual(sent["headers"]["X-Idempotency-Key"], self.key)
        self.assertNotIn("payer", response.json())
        with self.Session() as session:
            pedido = session.get(Pedido, self.pedido_id)
            self.assertTrue(pedido.codigo_retirada)
            self.assertEqual(pedido.status_pagamento, "pago")

    def test_total_tampering_boleto_google_and_raw_card_fields_rejected(self):
        for extra in [{"total": "0.01"}, {"items": []}, {"statement_descriptor": "outro"},
                      {"metodo": "boleto"}, {"metodo": "google_pay"},
                      {"card_number": "1111111111111111"}, {"payer": {"email": "x", "identification": {"type": "CPF", "number": "abc"}}}]:
            with self.subTest(extra=extra):
                self.assertEqual(self.pay(**extra).status_code, 422)
        self.post.assert_not_called()

    def test_wrong_customer_and_missing_order_cannot_charge_or_read(self):
        self.assertEqual(self.pay(uuid_client=str(uuid.uuid4())).status_code, 404)
        self.assertEqual(self.status(uuid_client=str(uuid.uuid4())).status_code, 404)
        self.post.assert_not_called()

    def test_duplicate_click_and_reload_do_not_create_another_charge(self):
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order("created", "waiting_payment"))
        first = self.pay().json()
        self.assertEqual(first["qr_code"], "PIX-UNIT-ONLY")
        self.assertEqual(self.pay().json()["status"], "pendente")
        self.assertEqual(self.status().json()["qr_code"], "PIX-UNIT-ONLY")
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)
        self.assertEqual(self.post.call_count, 1)

    def test_key_persisted_before_timeout_and_exact_retry_uses_same_key(self):
        def timeout(*a, **kw):
            with self.Session() as session:
                self.assertIsNotNone(session.get(TentativaPagamento, self.key))
            raise self.service.requests.Timeout()
        self.post.side_effect = timeout
        self.assertEqual(self.pay().json()["status"], "incerto")
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay().json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs["headers"]["X-Idempotency-Key"], self.key)

    def test_same_key_with_other_token_or_payer_is_rejected(self):
        self.post.side_effect = self.service.requests.Timeout()
        body = self.body(metodo="cartao", token="token-unit", payment_method_id="visa")
        self.assertEqual(self.client.post(f"/pedido/{self.pedido_id}/pagamento", json=body).status_code, 200)
        body["token"] = "other-token"
        self.assertEqual(self.client.post(f"/pedido/{self.pedido_id}/pagamento", json=body).status_code, 409)
        self.assertEqual(self.post.call_count, 1)

    def test_itens_quantidade_e_preco_unitario_vem_do_pedido_salvo(self):
        self.com_estoque()
        with self.Session() as session:
            # O dono mudou o preço depois da criação do pedido.
            session.get(Cardapio, self.produto_id).preco = Decimal("99.99")
            session.commit()
        resposta = self.pay(device_id="device-unit-01")
        self.assertEqual(resposta.status_code, 200, resposta.text)
        enviado = self.post.call_args.kwargs
        self.assertEqual(enviado["json"]["items"], [{"title": "Água",
                         "external_code": str(self.produto_id), "quantity": 2, "unit_price": "6.25"}])
        self.assertEqual(sum(Decimal(i["unit_price"]) * i["quantity"]
                             for i in enviado["json"]["items"]), Decimal(enviado["json"]["total_amount"]))
        self.assertEqual(enviado["headers"]["X-meli-session-id"], "device-unit-01")
        self.assertEqual(enviado["json"]["transactions"]["payments"][0]["payment_method"]["statement_descriptor"],
                         "SUPBAR")
        self.assertNotIn("device-unit-01", resposta.text)
        self.assertNotIn("dados_integracao", resposta.json())

    def test_pix_novo_envia_nome_no_meio_de_pagamento_e_persiste_a_escolha(self):
        resposta = self.pay()
        self.assertEqual(resposta.status_code, 200, resposta.text)
        enviado = self.post.call_args.kwargs
        self.assertEqual(enviado["json"]["transactions"]["payments"][0]["payment_method"],
                         {"id": "pix", "type": "bank_transfer", "statement_descriptor": "SUPBAR"})
        self.assertNotIn("statement_descriptor", enviado["json"])
        self.assertNotIn("descriptor_pix", enviado["json"])
        self.assertEqual(self.tentativa().dados_integracao["statement_descriptor"], "SUPBAR")
        self.assertIs(self.tentativa().dados_integracao["descriptor_pix"], True)

    def test_cartao_envia_nome_na_fatura_e_device_id_sem_persistir_token(self):
        resposta = self.pay(metodo="cartao", token="token-unit", payment_method_id="visa",
                            device_id="device-card-unit")
        self.assertEqual(resposta.status_code, 200, resposta.text)
        enviado = self.post.call_args.kwargs
        self.assertEqual(enviado["json"]["transactions"]["payments"][0]["payment_method"],
                         {"id": "visa", "type": "credit_card", "token": "token-unit",
                          "installments": 1, "statement_descriptor": "SUPBAR"})
        self.assertNotIn("statement_descriptor", enviado["json"])
        self.assertEqual(enviado["headers"]["X-meli-session-id"], "device-card-unit")
        self.assertNotIn("descriptor_pix", self.tentativa().dados_integracao)
        self.assertNotIn("token-unit", json.dumps(self.tentativa().dados_integracao))
        self.assertNotIn("device-card-unit", resposta.text)

    def test_device_id_invalido_e_rejeitado_antes_de_enviar_ao_provedor(self):
        for device in ("", "a" * 257, "abc\r\nX-Test: injetado", "abc\n", "com espaço", "acentuação", 123):
            with self.subTest(device=device):
                self.assertEqual(self.pay(device_id=device).status_code, 422)
        self.post.assert_not_called()

    def test_retomada_preserva_itens_e_device_id_mesmo_apos_editar_o_cardapio(self):
        self.com_estoque()
        self.post.side_effect = self.service.requests.Timeout()
        self.assertEqual(self.pay(device_id="device-first-unit").json()["status"], "incerto")
        primeiro = self.post.call_args.kwargs
        with self.Session() as session:
            produto = session.get(Cardapio, self.produto_id)
            produto.nome, produto.preco = "Água nova", Decimal("99.99")
            session.commit()
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay(device_id="device-other-session").json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs, primeiro)
        self.assertEqual(self.tentativa().dados_integracao["device_id"], "device-first-unit")

    def test_sem_device_id_nao_inventa_header_nem_o_acrescenta_na_retomada(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.assertEqual(self.pay().json()["status"], "incerto")
        primeiro = self.post.call_args.kwargs
        self.assertNotIn("X-meli-session-id", primeiro["headers"])
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay(device_id="device-arrived-later").json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs, primeiro)

    def test_tentativa_anterior_a_atualizacao_preserva_corpo_e_fingerprint_antigos(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.pay(metodo="cartao", token="token-unit", payment_method_id="visa")
        # Simula uma tentativa enviada pela versão anterior, sem os novos metadados.
        self.alterar_tentativa(dados_integracao=None)
        antigo = self.post.call_args.kwargs
        del antigo["json"]["items"]
        del antigo["json"]["transactions"]["payments"][0]["payment_method"]["statement_descriptor"]
        corpo_antigo = self.body(metodo="cartao", token="token-unit", payment_method_id="visa", installments=1)
        del corpo_antigo["uuid_client"], corpo_antigo["tentativa_id"]
        fingerprint = hashlib.sha256(json.dumps(corpo_antigo, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(self.tentativa().fingerprint, fingerprint)
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay(metodo="cartao", token="token-unit", payment_method_id="visa",
                                 device_id="new-device-unit").json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs, antigo)
        self.assertIsNone(self.tentativa().dados_integracao)

    def test_pix_anterior_sem_marcador_repete_corpo_original_apos_timeout(self):
        self.com_estoque()
        preparar_dados = self.service.dados_integracao

        def dados_anteriores(pedido, corpo):
            dados = preparar_dados(pedido, corpo)
            dados.pop("descriptor_pix")
            return dados

        self.post.side_effect = self.service.requests.Timeout()
        # A versão anterior salvava o texto, mas ainda não o enviava no Pix.
        with patch.object(self.service, "dados_integracao", side_effect=dados_anteriores):
            self.assertEqual(self.pay(device_id="device-first-unit").json()["status"], "incerto")
        primeiro = self.post.call_args.kwargs
        self.assertNotIn("statement_descriptor", primeiro["json"]["transactions"]["payments"][0]["payment_method"])
        snapshot = self.tentativa().dados_integracao
        self.assertEqual(snapshot["statement_descriptor"], "SUPBAR")
        self.assertNotIn("descriptor_pix", snapshot)
        corpo_original = json.dumps(primeiro["json"]).encode()
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay(device_id="device-new-session").json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs, primeiro)
        self.assertEqual(json.dumps(self.post.call_args.kwargs["json"]).encode(), corpo_original)
        self.assertEqual(self.tentativa().dados_integracao, snapshot)
        self.assertEqual(self.post.call_count, 2)

    def test_pix_antigo_com_snapshot_nulo_repete_corpo_original_apos_timeout(self):
        self.com_estoque()
        self.post.side_effect = self.service.requests.Timeout()
        with patch.object(self.service, "dados_integracao", return_value=None):
            self.assertEqual(self.pay().json()["status"], "incerto")
        primeiro = self.post.call_args.kwargs
        self.assertNotIn("items", primeiro["json"])
        self.assertNotIn("statement_descriptor", primeiro["json"]["transactions"]["payments"][0]["payment_method"])
        self.assertNotIn("X-meli-session-id", primeiro["headers"])
        corpo_original = json.dumps(primeiro["json"]).encode()
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order())
        self.assertEqual(self.pay(device_id="device-new-session").json()["status"], "pago")
        self.assertEqual(self.post.call_args.kwargs, primeiro)
        self.assertEqual(json.dumps(self.post.call_args.kwargs["json"]).encode(), corpo_original)
        self.assertIsNone(self.tentativa().dados_integracao)
        self.assertEqual(self.post.call_count, 2)

    def test_mismatched_amount_reference_or_nan_never_marks_paid(self):
        for changes in [{"total_amount": "0.01"}, {"total_amount": "NaN"}, {"external_reference": "foreign"}]:
            with self.subTest(changes=changes):
                self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order(**changes))
                self.assertEqual(self.pay().status_code, 502)
                with self.Session() as session:
                    self.assertNotEqual(session.get(Pedido, self.pedido_id).status_pagamento, "pago")

    def test_recusado_allows_new_attempt_but_pending_does_not(self):
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order("failed", "rejected"))
        self.assertEqual(self.pay().json()["status"], "recusado")
        old = self.key
        self.key = str(uuid.uuid4())
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order("created", "waiting_payment", id="ORDUNIT02"))
        self.assertEqual(self.pay().json()["status"], "pendente")
        # Reentrega de webhook antigo não transforma a tentativa antiga na atual.
        self.service.receber_order_transparente(self.order("failed", "rejected", id="ORDUNIT01", external_reference=f"supbar-{self.pedido_id}-{old}"))
        self.assertEqual(self.status().json()["tentativa_id"], self.key)
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)

    def test_gateway_400_can_be_corrected_but_409_and_500_stay_uncertain(self):
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay().status_code, 422)
        self.assertEqual(self.status().json()["status"], "recusado")
        self.key = str(uuid.uuid4())
        self.post.return_value = Mock(status_code=409)
        self.assertEqual(self.pay().status_code, 502)
        self.assertEqual(self.status().json()["status"], "incerto")
        self.post.return_value = Mock(status_code=500)
        self.assertEqual(self.pay().status_code, 502)
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)

    def test_webhook_recovers_timeout_without_external_id_and_is_idempotent(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.pay()
        with patch.object(self.legacy, "consultar_order", return_value=self.order()):
            self.legacy.atualizar_pedido_por_webhook("ORDUNIT01")
            with self.Session() as session:
                pickup = session.get(Pedido, self.pedido_id).codigo_retirada
            self.legacy.atualizar_pedido_por_webhook("ORDUNIT01")
            with self.Session() as session:
                self.assertEqual(session.get(Pedido, self.pedido_id).codigo_retirada, pickup)
        self.assertEqual(self.status().json()["status"], "pago")

    def test_unsigned_webhook_cannot_mark_paid(self):
        response = self.client.post('/webhooks/mercadopago?data.id=ORDUNIT01', json={})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(self.status().json()["status"], "novo")

    def test_signed_webhook_reconciles_only_order_fetched_from_mp(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.pay()
        message = 'id:ordunit01;request-id:request-unit;ts:123;'
        signature = hmac.new(b'unit-webhook', message.encode(), hashlib.sha256).hexdigest()
        with patch.object(self.legacy, "consultar_order", return_value=self.order()):
            response = self.client.post('/webhooks/mercadopago?data.id=ORDUNIT01', json={"status": "failed"},
                headers={"x-request-id": "request-unit", "x-signature": f"ts=123,v1={signature}"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.status().json()["status"], "pago")

    def test_public_config_has_no_secrets_and_apple_needs_configuration(self):
        response = self.client.get('/pagamentos/config')
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertTrue(response.json()['device_id_enabled'])
        self.assertNotIn('unit-only', response.text)
        self.assertFalse(response.json()['apple_pay']['enabled'])
        self.assertFalse(response.json()['google_pay']['enabled'])
        self.assertEqual(self.pay(metodo='apple_pay', token='token-unit', payment_method_id='visa').status_code, 409)
        self.post.assert_not_called()

    def test_configured_apple_pay_uses_order_token_and_card_is_not_persisted(self):
        with patch.multiple(self.config, MP_APPLE_PAY_ENABLED=True, MP_APPLE_MERCHANT_ID='merchant.unit', MP_APPLE_CERTIFICATE_HASH='public-hash'):
            self.assertTrue(self.client.get('/pagamentos/config').json()['apple_pay']['enabled'])
            self.assertEqual(self.pay(metodo='apple_pay', token='apple-token-unit', payment_method_id='visa').status_code, 200)
        sent = self.post.call_args.kwargs['json']['transactions']['payments'][0]['payment_method']
        self.assertEqual(sent['token'], 'apple-token-unit')
        self.assertEqual(sent['type'], 'credit_card')
        with self.Session() as session:
            row = session.get(TentativaPagamento, self.key)
            self.assertNotIn('apple-token-unit', json.dumps({k:v for k,v in row.__dict__.items() if k != '_sa_instance_state'}, default=str))

    def test_legacy_routes_cannot_create_other_charge_after_transparent(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.pay()
        for suffix in ('pix', 'checkout'):
            result = self.client.post(f'/pedido/{self.pedido_id}/{suffix}', json={"uuid_client": self.owner})
            self.assertEqual(result.status_code, 409, result.text)
        self.assertEqual(self.post.call_count, 1)

    def test_order_from_old_checkout_cannot_receive_new_transparent_charge(self):
        with self.Session() as session:
            session.get(Pedido, self.pedido_id).id_pagamento_externo = 'ORDLEGACY01'
            session.commit()
        self.assertEqual(self.pay().status_code, 409)
        self.post.assert_not_called()

    def test_periodic_status_does_not_call_payment_gateway(self):
        self.post.side_effect = lambda *a, **k: Mock(status_code=201, json=lambda: self.order("created", "waiting_payment"))
        self.pay()
        with patch.object(self.service, 'consultar_order') as get:
            self.assertEqual(self.status().status_code, 200)
            get.assert_not_called()
        with patch.object(self.service, 'consultar_order', return_value=self.order()):
            self.assertEqual(self.status(atualizar=True).json()['status'], 'pago')

    def test_legacy_pix_restored_without_creating_another_order(self):
        with self.Session() as session:
            session.get(Pedido, self.pedido_id).id_pagamento_externo = 'ORDLEGACY01'
            session.commit()
        dados = self.order('created', 'waiting_payment', id='ORDLEGACY01', external_reference=str(self.pedido_id))
        with patch.object(self.service, 'consultar_order', return_value=dados):
            result = self.status()
        self.assertEqual(result.json()['status'], 'pendente')
        self.assertEqual(result.json()['qr_code'], 'PIX-UNIT-ONLY')
        self.post.assert_not_called()

    def test_legacy_paid_reconciles_without_regenerating_pickup(self):
        with self.Session() as session:
            session.get(Pedido, self.pedido_id).id_pagamento_externo = 'ORDLEGACY01'
            session.commit()
        dados = self.order(id='ORDLEGACY01', external_reference=str(self.pedido_id))
        with patch.object(self.service, 'consultar_order', return_value=dados):
            self.assertEqual(self.status().json()['status'], 'pago')
        with self.Session() as session:
            pickup = session.get(Pedido, self.pedido_id).codigo_retirada
        self.assertEqual(self.status().json()['status'], 'pago')
        with self.Session() as session:
            self.assertEqual(session.get(Pedido, self.pedido_id).codigo_retirada, pickup)

    def test_uncertain_attempt_cannot_be_released_by_later_validation_error(self):
        self.post.side_effect = self.service.requests.Timeout()
        self.assertEqual(self.pay().json()['status'], 'incerto')
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay().status_code, 502)
        self.assertEqual(self.status().json()['status'], 'incerto')
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)

    @unittest.skipUnless(os.getenv("CHECKOUT_TEST_POSTGRES") == "1", "Requer PostgreSQL temporário local")
    def test_postgres_concurrent_clicks_only_call_gateway_once(self):
        import time
        from concurrent.futures import ThreadPoolExecutor
        def pending(*a, **k):
            time.sleep(0.2)
            return Mock(status_code=201, json=lambda: self.order("created", "waiting_payment"))
        self.post.side_effect = pending
        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(lambda _: self.pay().status_code, range(3)))
        self.assertEqual(results, [200, 200, 200])
        self.assertEqual(self.post.call_count, 1)

    @unittest.skipUnless(os.getenv("CHECKOUT_TEST_POSTGRES") == "1", "Requer PostgreSQL temporário local")
    def test_postgres_simultaneous_different_keys_cannot_charge_twice(self):
        import time
        from concurrent.futures import ThreadPoolExecutor
        def pending(*a, **k):
            time.sleep(0.2)
            return Mock(status_code=201, json=lambda: self.order("created", "waiting_payment",
                external_reference=k['json']['external_reference']))
        self.post.side_effect = pending
        bodies = [self.body(tentativa_id=str(uuid.uuid4())), self.body(tentativa_id=str(uuid.uuid4()))]
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda body: self.client.post(f"/pedido/{self.pedido_id}/pagamento", json=body).status_code, bodies))
        self.assertEqual(sorted(results), [200, 409])
        self.assertEqual(self.post.call_count, 1)


    # ---- Registro do envio ao Mercado Pago e liberação da reserva ----------------

    def com_estoque(self, saldo=5, quantidade=2):
        """Pedido de 2 x R$ 6,25 (= total de R$ 12,50) sobre um produto com saldo real."""
        with self.Session() as session:
            produto = Cardapio(nome="Água", tipo="Bebidas", preco=Decimal("6.25"),
                               disponivel=True, estoque_quantidade=saldo)
            session.add(produto)
            session.flush()
            session.add(ItemPedido(pedido_id=self.pedido_id, item_cardapio=produto.id,
                                   quantidade=quantidade, preco_unitario=Decimal("6.25")))
            session.commit()
            self.produto_id = produto.id

    def estoque(self):
        with self.Session() as session:
            produto = session.get(Cardapio, self.produto_id)
            motivos = [m.motivo for m in session.query(MovimentoEstoque)
                       .filter_by(produto_id=self.produto_id).order_by(MovimentoEstoque.id)]
            tentativa = session.get(TentativaPagamento, self.key)
            return {"saldo": produto.estoque_quantidade, "reservado": produto.estoque_reservado,
                    "estado": tentativa.estoque_estado if tentativa else None, "movimentos": motivos}

    def tentativa(self):
        with self.Session() as session:
            row = session.get(TentativaPagamento, self.key)
            session.expunge(row)
            return row

    def alterar_tentativa(self, **campos):
        with self.Session() as session:
            row = session.get(TentativaPagamento, self.key)
            for nome, valor in campos.items():
                setattr(row, nome, valor)
            session.commit()

    def test_envio_e_registrado_no_banco_antes_da_chamada_ao_mp(self):
        visto = {}
        def gateway(*a, **kw):
            visto["antes"] = self.tentativa()
            return Mock(status_code=201, json=lambda: self.order("created", "waiting_payment"))
        self.post.side_effect = gateway
        self.assertEqual(self.pay().status_code, 200)
        antes = visto["antes"]
        self.assertIsNotNone(antes.envio_iniciado_em)
        self.assertIsNotNone(antes.envio_responsavel)
        self.assertIsNone(antes.envio_concluido_em)
        depois = self.tentativa()
        self.assertEqual(depois.envio_responsavel, antes.envio_responsavel)
        self.assertGreaterEqual(depois.envio_concluido_em, depois.envio_iniciado_em)

    def test_tentativa_criada_mas_nunca_enviada_nao_conta_como_enviada(self):
        self.com_estoque()
        self.post.side_effect = self.service.requests.Timeout()
        self.assertEqual(self.pay().json()["status"], "incerto")
        # Estado de um processo que morreu depois de criar a tentativa e antes de enviar.
        self.alterar_tentativa(estado="preparado", envio_iniciado_em=None,
                               envio_responsavel=None, envio_concluido_em=None)
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        resposta = self.pay()
        self.assertEqual(resposta.status_code, 422, resposta.text)
        self.assertEqual(self.tentativa().estado, "recusado")
        self.assertEqual(self.estoque(), {"saldo": 5, "reservado": 0, "estado": "liberado",
                                          "movimentos": ["reserva", "liberacao"]})

    def test_envio_em_andamento_nao_duplica_e_envio_perdido_e_retomado_como_incerto(self):
        self.com_estoque()
        self.post.side_effect = self.service.requests.Timeout()
        self.pay()
        agora = datetime.now(timezone.utc)
        self.alterar_tentativa(estado="preparado", envio_responsavel="outra-chamada",
                               envio_iniciado_em=agora - timedelta(seconds=5), envio_concluido_em=None)
        resposta = self.pay()
        self.assertEqual((resposta.status_code, resposta.json()["status"]), (200, "preparado"))
        self.assertEqual(self.post.call_count, 1)
        # A chamada responsável sumiu: outra retoma com a mesma chave, mas tratando como incerto.
        self.alterar_tentativa(envio_iniciado_em=agora - timedelta(minutes=2))
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay().status_code, 502)
        self.assertEqual(self.post.call_args.kwargs["headers"]["X-Idempotency-Key"], self.key)
        self.assertEqual(self.tentativa().estado, "incerto")
        self.assertEqual(self.estoque()["reservado"], 2)
        self.assertNotIn("liberacao", self.estoque()["movimentos"])

    def test_chamada_simultanea_durante_recusa_definitiva_libera_a_reserva_uma_vez(self):
        self.com_estoque()
        segunda = []
        def gateway(*a, **kw):
            # A segunda chamada chega enquanto a primeira ainda espera o MP.
            with TestClient(self.app, client=(uuid.uuid4().hex, 50000)) as outro:
                segunda.append(outro.post(f"/pedido/{self.pedido_id}/pagamento", json=self.body()))
            return Mock(status_code=422)
        self.post.side_effect = gateway
        primeira = self.pay()
        self.assertEqual(primeira.status_code, 422, primeira.text)
        self.assertEqual((segunda[0].status_code, segunda[0].json()["status"]), (200, "preparado"))
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.estoque(), {"saldo": 5, "reservado": 0, "estado": "liberado",
                                          "movimentos": ["reserva", "liberacao"]})
        # Repetir depois da recusa não libera de novo nem chama o MP.
        self.assertEqual(self.pay().json()["status"], "recusado")
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.estoque()["movimentos"].count("liberacao"), 1)

    def test_envio_antigo_nao_decide_por_novo_responsavel(self):
        self.com_estoque()
        novo_responsavel = str(uuid.uuid4())

        def gateway(*a, **kw):
            # O envio perdeu o prazo e outra chamada assumiu antes desta resposta.
            self.alterar_tentativa(envio_responsavel=novo_responsavel,
                                   envio_iniciado_em=datetime.now(timezone.utc),
                                   envio_concluido_em=None)
            return Mock(status_code=422)

        self.post.side_effect = gateway
        resposta = self.pay()
        self.assertEqual((resposta.status_code, resposta.json()["status"]), (200, "preparado"))
        tentativa = self.tentativa()
        self.assertEqual(tentativa.envio_responsavel, novo_responsavel)
        self.assertIsNone(tentativa.envio_concluido_em)
        self.assertEqual(self.estoque()["reservado"], 2)
        self.assertNotIn("liberacao", self.estoque()["movimentos"])

    def test_aprovacao_durante_envio_nao_e_rebaixada_por_timeout(self):
        self.com_estoque()

        def gateway(*a, **kw):
            self.assertTrue(self.service.receber_order_transparente(self.order()))
            raise requests.Timeout("A resposta chegou depois da confirmação")

        self.post.side_effect = gateway
        resposta = self.pay()
        self.assertEqual((resposta.status_code, resposta.json()["status"]), (200, "pago"))
        self.assertEqual(self.estoque(), {"saldo": 3, "reservado": 0, "estado": "vendido",
                                          "movimentos": ["reserva", "venda"]})
        self.assertEqual(self.tentativa().estado, "pago")
        self.assertIsNotNone(self.tentativa().envio_concluido_em)

    @unittest.skipUnless(os.getenv("CHECKOUT_TEST_POSTGRES") == "1", "Requer PostgreSQL temporário local")
    def test_postgres_chamadas_simultaneas_com_recusa_definitiva_liberam_a_reserva_uma_vez(self):
        import time
        from concurrent.futures import ThreadPoolExecutor
        self.com_estoque()
        def recusa(*a, **k):
            time.sleep(0.3)
            return Mock(status_code=422)
        self.post.side_effect = recusa
        with ThreadPoolExecutor(max_workers=4) as pool:
            codigos = list(pool.map(lambda _: self.pay().status_code, range(4)))
        self.assertEqual(sorted(codigos), [200, 200, 200, 422])
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.estoque(), {"saldo": 5, "reservado": 0, "estado": "liberado",
                                          "movimentos": ["reserva", "liberacao"]})

    def servidor_que_recebe_e_derruba(self):
        """Aceita a conexão, lê o pedido inteiro e fecha sem responder (queda de conexão real)."""
        recebidos = []
        servidor = socket.socket()
        servidor.bind(("127.0.0.1", 0))
        servidor.listen(5)
        def atender():
            while True:
                try:
                    conexao, _ = servidor.accept()
                except OSError:
                    return
                dados = b""
                while b"\r\n\r\n" not in dados:
                    dados += conexao.recv(4096)
                cabecalho, _, corpo = dados.partition(b"\r\n\r\n")
                tamanho = int(next(l.split(b":")[1] for l in cabecalho.split(b"\r\n")
                                   if l.lower().startswith(b"content-length")))
                while len(corpo) < tamanho:
                    corpo += conexao.recv(4096)
                recebidos.append((cabecalho.decode(), corpo))
                conexao.close()
        threading.Thread(target=atender, daemon=True).start()
        self.addCleanup(servidor.close)
        return servidor.getsockname()[1], recebidos

    def test_falha_de_conexao_real_preserva_a_reserva_ate_confirmar_o_resultado(self):
        self.com_estoque()
        porta, recebidos = self.servidor_que_recebe_e_derruba()
        # requests.request não é o requests.post mockado: a chamada abaixo usa um socket de verdade.
        self.post.side_effect = lambda url, **kw: requests.request(
            "POST", f"http://127.0.0.1:{porta}/v1/orders", **kw)

        resposta = self.pay()
        self.assertEqual((resposta.status_code, resposta.json()["status"]), (200, "incerto"))
        # O pedido de fato chegou ao outro lado: a cobrança pode existir no MP.
        self.assertEqual(len(recebidos), 1)
        self.assertIn(f"x-idempotency-key: {self.key}".lower(), recebidos[0][0].lower())
        self.assertEqual(self.estoque(), {"saldo": 5, "reservado": 2, "estado": "reservado",
                                          "movimentos": ["reserva"]})

        # Passa muito tempo. Tempo sozinho não libera a unidade.
        antigo = datetime.now(timezone.utc) - timedelta(hours=6)
        self.alterar_tentativa(criado_em=antigo, atualizado_em=antigo, envio_iniciado_em=antigo,
                               envio_concluido_em=antigo, pix_limite_em=antigo)
        conciliacao = importlib.import_module("src.services.conciliacao_estoque")
        with patch.object(conciliacao, "Session", self.Session), \
                patch.object(conciliacao, "consultar_order", side_effect=AssertionError("sem order_id")):
            conciliacao.conciliar_pendentes()
        self.assertEqual(self.estoque()["reservado"], 2)

        # Nem uma nova resposta de validação do MP libera uma tentativa que pode ter sido enviada.
        self.post.side_effect = None
        self.post.return_value = Mock(status_code=400)
        self.assertEqual(self.pay().status_code, 502)
        self.assertEqual(self.pay(tentativa_id=str(uuid.uuid4())).status_code, 409)
        self.assertEqual(self.tentativa().estado, "incerto")
        self.assertEqual(self.estoque(), {"saldo": 5, "reservado": 2, "estado": "reservado",
                                          "movimentos": ["reserva"]})

        # O resultado real chega: o pedido já estava pago. A unidade é vendida, nunca liberada.
        with patch.object(self.legacy, "consultar_order", return_value=self.order()):
            self.legacy.atualizar_pedido_por_webhook("ORDUNIT01")
        self.assertEqual(self.estoque(), {"saldo": 3, "reservado": 0, "estado": "vendido",
                                          "movimentos": ["reserva", "venda"]})
        self.assertEqual(self.status().json()["status"], "pago")


if __name__ == '__main__':
    unittest.main()
