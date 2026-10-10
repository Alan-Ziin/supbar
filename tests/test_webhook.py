"""Integração com PostgreSQL local e Mercado Pago substituído por respostas de teste."""
import hashlib
import hmac
import importlib
import os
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
        cls.db_name = 'supbar_test_' + uuid.uuid4().hex[:12]
        cls.admin = psycopg2.connect(
            host=os.getenv('TEST_DB_HOST', '127.0.0.1'),
            port=os.getenv('TEST_DB_PORT', '5432'),
            user=os.getenv('TEST_DB_USER', 'supbar'),
            password=os.getenv('TEST_DB_PASSWORD', ''), dbname='postgres')
        cls.admin.autocommit = True
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(cls.db_name)))
        cls.env = patch.dict(os.environ, {
            'DB_HOST': os.getenv('TEST_DB_HOST', '127.0.0.1'),
            'DB_PORT': os.getenv('TEST_DB_PORT', '5432'),
            'DB_USER': os.getenv('TEST_DB_USER', 'supbar'),
            'DB_PASSWORD': os.getenv('TEST_DB_PASSWORD', ''),
            'DB_NAME': cls.db_name, 'BAR_API_KEY': 'local-test-only',
            'MP_ACCESS_TOKEN': 'local-test-only', 'MP_WEBHOOK_SECRET': 'local-test-secret',
        })
        cls.env.start()
        cls.main = importlib.import_module('src.main')
        cls.client = TestClient(cls.main.app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.main.engine.dispose()
        cls.env.stop()
        with cls.admin.cursor() as cursor:
            cursor.execute(sql.SQL('DROP DATABASE {}').format(sql.Identifier(cls.db_name)))
        cls.admin.close()

    def setUp(self):
        self.order_id = 'ORD' + uuid.uuid4().hex[:24]
        self.uuid = str(uuid.uuid4())
        with self.main.Session() as session:
            client = self.main.Client(uuid=self.uuid)
            session.add(client)
            session.flush()
            pedido = self.main.Pedido(client_id=client.id, total=Decimal('10.00'),
                                      status='criado', status_pagamento='aguardando_pagamento',
                                      id_pagamento_externo=self.order_id)
            session.add(pedido)
            session.commit()
            self.pedido_id = pedido.id

    def headers(self, order_id=None, secret='local-test-secret'):
        order_id = order_id or self.order_id
        manifest = f'id:{order_id};request-id:req-test;ts:1700000000;'
        signature = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
        return {'x-request-id': 'req-test', 'x-signature': f'ts=1700000000,v1={signature}'}

    def data(self, **changes):
        return {'id': self.order_id, 'status': 'processed', 'total_amount': '10.00',
                'external_reference': str(self.pedido_id), **changes}

    def notify(self, headers=None, body=None, query=None):
        return self.client.post('/webhooks/mercadopago',
            params=query or {'data.id': self.order_id},
            headers=self.headers() if headers is None else headers,
            json=body or {'type': 'order', 'data': {'id': self.order_id}})

    def state(self):
        with self.main.Session() as session:
            pedido = session.get(self.main.Pedido, self.pedido_id)
            return pedido.status_pagamento, pedido.codigo_retirada, pedido.pago_em

    def test_missing_or_forged_signature_never_calls_gateway(self):
        with patch.object(self.main, 'consultar_order') as gateway:
            for headers in ({}, self.headers(secret='wrong'),
                            {'x-signature': 'ts=bad,v1=x', 'x-request-id': 'req-test'},
                            {'x-signature': b'ts=1700000000,v1=\xe9', 'x-request-id': 'req-test'}):
                with self.subTest(headers_present=bool(headers)):
                    self.assertEqual(self.notify(headers=headers).status_code, 401)
            gateway.assert_not_called()
        self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_query_id_tampering_and_duplicate_parameters(self):
        with patch.object(self.main, 'consultar_order') as gateway:
            self.assertEqual(self.notify(query={'data.id': 'OTHER'}).status_code, 401)
            self.assertEqual(self.notify(query=[('data.id', self.order_id), ('data.id', 'OTHER')]).status_code, 401)
            gateway.assert_not_called()

    def test_body_cannot_replace_signed_resource(self):
        with patch.object(self.main, 'consultar_order') as gateway:
            self.assertEqual(self.notify(body={'type': 'order', 'data': {'id': 'OTHER'}}).status_code, 400)
            gateway.assert_not_called()

    def test_paid_notification_is_idempotent_and_qr_has_single_use(self):
        with patch.object(self.main, 'consultar_order', return_value=self.data()):
            self.assertEqual(self.notify().status_code, 200)
            original = self.state()
            self.assertEqual(original[0], 'pago')
            self.assertIsNotNone(original[1])
            with ThreadPoolExecutor(max_workers=3) as pool:
                results = list(pool.map(lambda _: self.notify().status_code, range(3)))
            self.assertEqual(results, [200, 200, 200])
            self.assertEqual(self.state(), original)
            auth = {'X-API-Key': 'local-test-only'}
            route = '/retirada/' + original[1]
            self.assertEqual(self.client.post(route, headers=auth).status_code, 200)
            self.assertEqual(self.client.post(route, headers=auth).status_code, 409)
            self.assertEqual(self.client.get(route, headers=auth).status_code, 409)
            self.assertEqual(self.notify().status_code, 200)
            self.assertEqual(self.state(), original)
            orders = self.client.get(f'/clientes/{self.uuid}/pedidos').json()
            self.assertIsNone(orders[0]['codigo_retirada'])

    def test_wrong_amount_status_reference_or_order_never_pays(self):
        cases = [{'total_amount': '9.99'}, {'status': 'created'},
                 {'external_reference': '999999999'}, {'id': 'OTHER'},
                 {'total_amount': 'invalid'}, {'total_amount': 'NaN'}]
        for changes in cases:
            with self.subTest(changes=changes), patch.object(self.main, 'consultar_order', return_value=self.data(**changes)):
                self.assertEqual(self.notify().status_code, 200)
                self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_forged_body_payment_status_is_ignored(self):
        with patch.object(self.main, 'consultar_order', return_value=self.data(status='created')):
            self.assertEqual(self.notify(body={'type': 'order', 'data': {
                'id': self.order_id, 'status': 'processed', 'total_amount': '10.00'}}).status_code, 200)
        self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_gateway_failure_returns_retryable_error(self):
        with patch.object(self.main.requests, 'get', side_effect=self.main.requests.Timeout):
            self.assertEqual(self.notify().status_code, 502)
        self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_unregistered_order_requests_redelivery(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = None
            session.commit()
        with patch.object(self.main, 'consultar_order', return_value=self.data()):
            self.assertEqual(self.notify().status_code, 503)

    def test_manual_confirmation_uses_gateway_and_preserves_paid_qr(self):
        with patch.object(self.main, 'consultar_order', return_value=self.data()) as gateway:
            result = self.client.post(f'/pedido/{self.pedido_id}/confirmar-pagamento',
                                      json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()['status_pagamento'], 'pago')
            gateway.assert_called_once_with(self.order_id)
        original = self.state()
        self.assertIsNotNone(original[1])
        with patch.object(self.main, 'consultar_order') as gateway:
            self.assertEqual(self.client.post(f'/pedido/{self.pedido_id}/confirmar-pagamento',
                json={'uuid_client': self.uuid}).status_code, 200)
            gateway.assert_not_called()
        self.assertEqual(self.state(), original)

    def test_manual_confirmation_rejects_wrong_owner(self):
        with patch.object(self.main, 'consultar_order') as gateway:
            result = self.client.post(f'/pedido/{self.pedido_id}/confirmar-pagamento',
                                      json={'uuid_client': str(uuid.uuid4())})
            self.assertEqual(result.status_code, 404)
            gateway.assert_not_called()

    def test_manual_confirmation_never_approves_wrong_amount_reference_or_status(self):
        for changes in ({'total_amount': '9.00'}, {'external_reference': '999999999'},
                        {'status': 'created'}, {'id': 'OTHER'}):
            with self.subTest(changes=changes), patch.object(self.main, 'consultar_order', return_value=self.data(**changes)):
                result = self.client.post(f'/pedido/{self.pedido_id}/confirmar-pagamento', json={'uuid_client': self.uuid})
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json()['status_pagamento'], 'aguardando_pagamento')
                self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_manual_confirmation_gateway_timeout_keeps_order_pending(self):
        with patch.object(self.main.requests, 'get', side_effect=self.main.requests.Timeout):
            result = self.client.post(f'/pedido/{self.pedido_id}/confirmar-pagamento', json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 502)
        self.assertEqual(self.state()[0], 'aguardando_pagamento')

    def test_reopening_pix_reuses_existing_order(self):
        data = self.data(status='created', transactions={'payments': [{'payment_method': {'qr_code': 'test-pix'}}]})
        with patch.object(self.main, 'consultar_order', return_value=data), patch.object(self.main, 'criar_order_pix') as create:
            result = self.client.post(f'/pedido/{self.pedido_id}/pix', json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()['qr_code'], 'test-pix')
            create.assert_not_called()

    def test_gateway_invalid_json_is_retryable(self):
        response = Mock(status_code=200)
        response.json.side_effect = ValueError('invalid json')
        with patch.object(self.main.requests, 'get', return_value=response):
            self.assertEqual(self.notify().status_code, 502)

    def test_pix_gateway_rejection_logs_status_without_response_body(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = None
            session.commit()
        response = Mock(status_code=401)
        response.json.return_value = {'error': 'unauthorized', 'message': 'never-log-this',
                                      'cause': [{'code': 'private-test-token'}]}
        with patch.object(self.main.requests, 'post', return_value=response), self.assertLogs('src.main', level='WARNING') as logs:
            result = self.client.post(f'/pedido/{self.pedido_id}/pix', json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 502)
        output = '\n'.join(logs.output)
        self.assertIn('operacao=criar_order status_http=401 codigos=unauthorized', output)
        self.assertNotIn('never-log-this', output)
        self.assertNotIn('private-test-token', output)
        self.assertNotIn('local-test-only', output)
        with self.main.Session() as session:
            self.assertIsNone(session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo)

    def test_pix_reopen_logs_gateway_http_error(self):
        response = Mock(status_code=429)
        response.json.return_value = {'error': 'too_many_requests'}
        with patch.object(self.main.requests, 'get', return_value=response), self.assertLogs('src.main', level='WARNING') as logs:
            result = self.client.post(f'/pedido/{self.pedido_id}/pix', json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 502)
        self.assertIn('operacao=consultar_order status_http=429', '\n'.join(logs.output))

    def test_gateway_conflict_code_is_not_hidden_by_old_allowlist(self):
        for payload in ([{'code': 'idempotency_conflict', 'message': 'do-not-print'}],
                        {'errors': [{'error_code': 'idempotency_conflict'}]}):
            with self.subTest(payload=payload), self.assertLogs('src.main', level='WARNING') as logs:
                response = Mock(status_code=409)
                response.json.return_value = payload
                self.main.registrar_erro_mp(response, 'criar_order')
            self.assertIn('status_http=409 codigos=idempotency_conflict', '\n'.join(logs.output))
            self.assertNotIn('do-not-print', '\n'.join(logs.output))

    def test_gateway_log_never_exposes_configured_secret_even_as_error_code(self):
        response = Mock(status_code=409)
        response.json.return_value = {'code': 'private_test_secret'}
        with patch.object(self.main, 'MP_ACCESS_TOKEN', 'private_test_secret'), self.assertLogs('src.main', level='WARNING') as logs:
            self.main.registrar_erro_mp(response, 'criar_order')
        self.assertNotIn('private_test_secret', '\n'.join(logs.output))

    def test_missing_webhook_secret_fails_closed(self):
        with patch.object(self.main, 'MP_WEBHOOK_SECRET', None), patch.object(self.main, 'consultar_order') as gateway:
            self.assertEqual(self.notify().status_code, 503)
            gateway.assert_not_called()

    def test_diagnostic_logs_metadata_without_secret_or_signature(self):
        headers = self.headers(secret='wrong')
        with self.assertLogs('src.webhook', level='WARNING') as logs:
            self.assertEqual(self.notify(headers=headers).status_code, 401)
        output = '\n'.join(logs.output)
        self.assertIn("x-request-id='req-test'", output)
        self.assertIn('segredo_com_espacos=False', output)
        self.assertNotIn('local-test-secret', output)
        self.assertNotIn(headers['x-signature'], output)
        self.assertNotIn(headers['x-signature'].split('v1=')[1], output)

    def test_controlled_diagnostic_authenticates_without_gateway_or_payment_changes(self):
        from scripts.diagnosticar_webhook import montar_requisicao
        original = self.state()
        request_id, request = montar_requisicao('local-test-secret')
        self.assertIn(request_id, dict(request.header_items()).values())
        with patch.object(self.main, 'consultar_order') as gateway:
            result = self.client.post('/webhooks/mercadopago?data.id=DIAGNOSTICO',
                                      headers=dict(request.header_items()), content=request.data)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json(), {'received': True, 'ignored': True})
            gateway.assert_not_called()
        self.assertEqual(self.state(), original)

    def test_diagnostic_variant_cannot_authorize_unsigned_request_id(self):
        manifest = f'id:{self.order_id};ts:1700000000;'
        signature = hmac.new(b'local-test-secret', manifest.encode(), hashlib.sha256).hexdigest()
        headers = {'x-request-id': 'req-test', 'x-signature': f'ts=1700000000,v1={signature}'}
        with self.assertLogs('src.webhook', level='WARNING') as logs, patch.object(self.main, 'consultar_order') as gateway:
            self.assertEqual(self.notify(headers=headers).status_code, 401)
            gateway.assert_not_called()
        self.assertIn('sem_request_id_confere=True', '\n'.join(logs.output))

    def test_reference_signature_is_diagnostic_only(self):
        reference = str(self.pedido_id)
        manifest = f'id:{reference};request-id:req-test;ts:1700000000;'
        signature = hmac.new(b'local-test-secret', manifest.encode(), hashlib.sha256).hexdigest()
        with self.assertLogs('src.webhook', level='WARNING') as logs, patch.object(self.main, 'consultar_order') as gateway:
            result = self.notify(query={'data.id': self.order_id, 'data.external_reference': reference},
                headers={'x-request-id': 'req-test', 'x-signature': f'ts=1700000000,v1={signature}'})
            self.assertEqual(result.status_code, 401)
            gateway.assert_not_called()
        self.assertIn('referencia_confere=True', '\n'.join(logs.output))

    def test_automatic_notification_origin_is_logged_without_payload_dump(self):
        body = {'application_id': '697434144150437', 'live_mode': False,
                'type': 'order', 'data': {'id': self.order_id, 'private_field': 'never-log-this'}}
        with self.assertLogs('src.main', level='WARNING') as logs:
            self.assertEqual(self.notify(headers=self.headers(secret='wrong'), body=body).status_code, 401)
        output = '\n'.join(logs.output)
        self.assertIn('application_id=697434144150437 live_mode=False id_corpo_igual=True', output)
        self.assertIn('request_id_headers=1 signature_headers=1', output)
        self.assertNotIn('never-log-this', output)

    def test_new_pix_persists_order_and_accepts_processed_gateway_response(self):
        with self.main.Session() as session:
            session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo = None
            session.commit()
        data = self.data(transactions={'payments': [{'payment_method': {'qr_code': 'test-pix'}}]})
        with patch.object(self.main, 'criar_order_pix', return_value=data) as create:
            result = self.client.post(f'/pedido/{self.pedido_id}/pix', json={'uuid_client': self.uuid})
            self.assertEqual(result.status_code, 200)
            create.assert_called_once_with(self.pedido_id, Decimal('10.00'))
        self.assertEqual(self.state()[0], 'pago')
        with self.main.Session() as session:
            self.assertEqual(session.get(self.main.Pedido, self.pedido_id).id_pagamento_externo, self.order_id)


if __name__ == '__main__':
    unittest.main()
