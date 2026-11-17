"""PostgreSQL local isolado. Nenhuma chamada real ao Mercado Pago.

RETIRADAS_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_retiradas.py -v
Usa exclusivamente 127.0.0.1:55440/supbar_retirada_test.
"""
import importlib
import os
import secrets
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, text

from models.models import (
    Base, Bartender, Cardapio, Client, ItemPedido, Pedido,
    RegistroRetirada, SessaoBartender, TentativaPagamento,
)


@unittest.skipUnless(os.getenv("RETIRADAS_TEST_POSTGRES") == "1", "Requer Postgres local isolado")
class RetiradaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.environment = patch.dict(os.environ, {
            "DB_HOST": "127.0.0.1", "DB_PORT": "55440",
            "DB_NAME": "supbar_retirada_test", "DB_USER": "postgres",
            "DB_PASSWORD": "retirada-local-only", "BAR_API_KEY": "bar-unit-only",
            "DONO_API_KEY": "owner-unit-only", "FRONTEND_URL": "https://example.test",
            "MP_ACCESS_TOKEN": "unit-only", "MP_PUBLIC_KEY": "TEST-unit-only",
            "MP_WEBHOOK_SECRET": "unit-only", "APP_ENV": "production",
        })
        cls.environment.start()
        cls.main = importlib.import_module("src.main")
        cls.db = importlib.import_module("src.database")
        cls.checkout = importlib.import_module("src.services.checkout")
        cls.bar = importlib.import_module("src.routers.bar")
        cls.sessoes = importlib.import_module("src.sessoes")
        cls.engine, cls.Session = cls.db.engine, cls.db.Session
        cls.owner_headers = {"X-API-Key": "owner-unit-only"}
        cls.bar_headers = {"X-API-Key": "bar-unit-only"}

    @classmethod
    def tearDownClass(cls):
        Base.metadata.drop_all(cls.engine)
        cls.engine.dispose()
        cls.environment.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.client = TestClient(self.main.app, client=(uuid.uuid4().hex, 50000))
        self.uuid_cliente = str(uuid.uuid4())
        self.codigo = str(uuid.uuid4())
        self.token = secrets.token_urlsafe(32)
        with self.Session() as session:
            cliente = Client(uuid=self.uuid_cliente)
            bartender = Bartender(nome="João", sobrenome="Silva", login="joao.silva.1",
                                  senha_hash="unit-only", ativo=True)
            produto = Cardapio(nome="Água", preco=Decimal("6.25"), tipo="Bebidas",
                              disponivel=True)
            session.add_all([cliente, bartender, produto])
            session.flush()
            pedido = Pedido(client_id=cliente.id, status="criado", status_pagamento="pago",
                            total=Decimal("12.50"), codigo_retirada=self.codigo,
                            id_pagamento_externo="ORDUNITPAID", pago_em=datetime.now(timezone.utc))
            session.add(pedido)
            session.flush()
            session.add_all([
                ItemPedido(pedido_id=pedido.id, item_cardapio=produto.id, quantidade=2,
                           preco_unitario=Decimal("6.25")),
                SessaoBartender(token_hash=self.sessoes.hash_token(self.token),
                               bartender_id=bartender.id,
                               expira_em=datetime.now(timezone.utc) + timedelta(hours=1)),
                TentativaPagamento(id=str(uuid.uuid4()), pedido_id=pedido.id, metodo="pix",
                                  fingerprint="a" * 64, estado="pago", order_id="ORDUNITPAID",
                                  pagador_email="buyer@example.test", pagador_documento_tipo="CPF",
                                  pagador_documento="12345678909"),
            ])
            session.commit()
            self.pedido_id, self.bartender_id, self.produto_id = pedido.id, bartender.id, produto.id
        self.headers = {"Authorization": f"Bearer {self.token}"}

    def tearDown(self):
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def confirmar(self, headers=None, **kwargs):
        return self.client.post(f"/retirada/{self.codigo}", headers=headers or self.headers, **kwargs)

    def listar(self, headers=None, **params):
        return self.client.get("/dono/retiradas", headers=headers or self.owner_headers, params=params)

    def registro(self):
        return self.listar().json()["registros"][0]

    def test_entrega_e_registro_atomicos_com_identidade_valor_e_itens(self):
        result = self.confirmar()
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json(), {"id": self.pedido_id, "status": "retirado"})
        registro = self.registro()
        self.assertEqual(registro["bartender"], {"id": self.bartender_id, "nome": "João Silva", "login": "joao.silva.1"})
        self.assertEqual(registro["total"], "12.50")
        self.assertEqual(registro["itens"], [{"nome": "Água", "quantidade": 2, "preco_unitario": "6.25"}])
        self.assertEqual(registro["pagador"]["email"], "buyer@example.test")
        self.assertEqual(registro["id_pagamento_externo"], "ORDUNITPAID")
        self.assertNotIn(self.token, str(registro))
        self.assertNotIn("codigo_retirada", registro)
        with self.Session() as session:
            pedido = session.get(Pedido, self.pedido_id)
            self.assertEqual(pedido.status, "retirado")
            self.assertEqual(pedido.retirado_em, session.get(RegistroRetirada, registro["id"]).retirado_em)

    def test_documento_mascarado_na_lista_e_completo_so_no_detalhe_do_dono(self):
        self.confirmar()
        resposta = self.listar()
        self.assertEqual(resposta.headers["cache-control"], "no-store")
        registro = resposta.json()["registros"][0]
        self.assertEqual(registro["pagador"]["documento"], "*******8909")
        detalhe = self.client.get(f'/dono/retiradas/{registro["id"]}', headers=self.owner_headers)
        self.assertEqual(detalhe.status_code, 200)
        self.assertEqual(detalhe.json()["pagador"]["documento"], "12345678909")
        self.assertEqual(detalhe.headers["cache-control"], "no-store")

    def test_historico_bloqueado_para_cliente_bartender_e_chave_bar(self):
        self.confirmar()
        registro = self.registro()
        for headers in [{}, self.headers, self.bar_headers, {"X-API-Key": "wrong"}]:
            for rota in ["/dono/retiradas", f'/dono/retiradas/{registro["id"]}']:
                with self.subTest(headers=list(headers), rota=rota):
                    resposta = self.client.get(rota, headers=headers)
                    self.assertEqual(resposta.status_code, 401)
                    self.assertNotIn("buyer@example.test", resposta.text)
                    self.assertNotIn("12345678909", resposta.text)

    def test_rotas_de_cliente_e_bar_nao_expoem_documento_email_ou_historico(self):
        for resposta in [
            self.client.get(f"/retirada/{self.codigo}", headers=self.headers),
            self.client.get("/pedidos", headers=self.headers),
            self.client.get(f"/clientes/{self.uuid_cliente}/pedidos"),
            self.client.post(f"/pedido/{self.pedido_id}/pagamento/status", json={"uuid_client": self.uuid_cliente}),
        ]:
            self.assertEqual(resposta.status_code, 200, resposta.text)
            self.assertNotIn("buyer@example.test", resposta.text)
            self.assertNotIn("12345678909", resposta.text)

    def test_repeticao_retorna_409_sem_alterar_autor_e_horario(self):
        self.confirmar()
        antes = self.registro()
        self.assertEqual(self.confirmar(self.bar_headers).status_code, 409)
        self.assertEqual(self.client.get(f"/retirada/{self.codigo}", headers=self.headers).status_code, 409)
        self.assertEqual(self.registro(), antes)
        self.assertEqual(len(self.listar().json()["registros"]), 1)

    def test_duas_confirmacoes_simultaneas_geram_uma_unica_entrega_e_registro(self):
        def requisitar(_):
            with TestClient(self.main.app) as client:
                return client.post(f"/retirada/{self.codigo}", headers=self.headers).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            resultados = list(pool.map(requisitar, range(2)))
        self.assertEqual(sorted(resultados), [200, 409])
        self.assertEqual(len(self.listar().json()["registros"]), 1)

    def test_snapshot_preservado_apos_mudancas_no_produto_e_bartender(self):
        self.confirmar()
        antes = self.registro()
        with self.Session() as session:
            bartender = session.get(Bartender, self.bartender_id)
            bartender.nome, bartender.login, bartender.ativo = "Outro", "outro.login", False
            produto = session.get(Cardapio, self.produto_id)
            produto.nome, produto.preco, produto.excluido = "Outro produto", Decimal("99.00"), True
            tentativa = session.query(TentativaPagamento).first()
            tentativa.pagador_email, tentativa.pagador_documento = "outro@example.test", "99999999999"
            session.commit()
        self.assertEqual(self.registro(), antes)

    def test_sem_pagamento_confirmado_nao_pode_consultar_nem_entregar(self):
        for status in ["aguardando_pagamento", "reembolsado", "cancelado"]:
            with self.subTest(status=status):
                with self.Session() as session:
                    session.get(Pedido, self.pedido_id).status_pagamento = status
                    session.commit()
                self.assertEqual(self.client.get(f"/retirada/{self.codigo}", headers=self.headers).status_code, 409)
                self.assertEqual(self.confirmar().status_code, 409)
                self.assertEqual(self.listar().json()["registros"], [])

    def test_falha_ao_gravar_log_desfaz_retirada(self):
        original = self.bar.registrar_retirada
        def falhar(*args):
            original(*args)
            raise RuntimeError("Falha simulada ao persistir histórico")
        with patch.object(self.bar, "registrar_retirada", side_effect=falhar):
            with TestClient(self.main.app, raise_server_exceptions=False) as client:
                resposta = client.post(f"/retirada/{self.codigo}", headers=self.headers)
        self.assertEqual(resposta.status_code, 500)
        with self.Session() as session:
            pedido = session.get(Pedido, self.pedido_id)
            self.assertEqual(pedido.status, "criado")
            self.assertIsNone(pedido.retirado_em)
            self.assertEqual(session.query(func.count(RegistroRetirada.id)).scalar(), 0)

    def test_chave_compartilhada_registra_origem_sem_inventar_funcionario(self):
        self.assertEqual(self.confirmar(self.bar_headers).status_code, 200)
        registro = self.registro()
        self.assertEqual(registro["origem"], "chave_bar")
        self.assertIsNone(registro["bartender"])

    def test_sessoes_expiradas_revogadas_e_contas_inativas_nao_entregam(self):
        for estado in ["expirada", "inativa", "revogada"]:
            with self.subTest(estado=estado):
                with self.Session() as session:
                    bartender = session.get(Bartender, self.bartender_id)
                    sessao = session.get(SessaoBartender, self.sessoes.hash_token(self.token))
                    if estado == "expirada":
                        sessao.expira_em = datetime.now(timezone.utc) - timedelta(seconds=1)
                    elif estado == "inativa":
                        sessao.expira_em = datetime.now(timezone.utc) + timedelta(hours=1)
                        bartender.ativo = False
                    else:
                        bartender.ativo = True
                        session.delete(sessao)
                    session.commit()
                self.assertEqual(self.confirmar().status_code, 401)
                self.assertEqual(self.listar().json()["registros"], [])

    def test_bartender_do_corpo_ou_cabecalho_nao_substitui_sessao(self):
        headers = {**self.headers, "X-Bartender-Id": "999", "X-API-Key": "bar-unit-only"}
        self.assertEqual(self.confirmar(headers, json={"bartender_id": 999, "nome": "Falso", "total": "0.01"}).status_code, 200)
        registro = self.registro()
        self.assertEqual(registro["bartender"]["id"], self.bartender_id)
        self.assertEqual(registro["total"], "12.50")

    def test_pagamento_legado_nao_inventa_dados_do_pagador(self):
        with self.Session() as session:
            session.query(TentativaPagamento).delete()
            session.commit()
        self.confirmar()
        self.assertEqual(self.registro()["pagador"], {"email": None, "documento_tipo": None, "documento": None})

    def test_tentativa_recusada_mais_nova_nao_contamina_pagador_aprovado(self):
        with self.Session() as session:
            session.add(TentativaPagamento(id=str(uuid.uuid4()), pedido_id=self.pedido_id,
                metodo="cartao", fingerprint="b" * 64, estado="recusado", order_id="ORDFAILED",
                pagador_email="recusado@example.test", pagador_documento_tipo="CPF", pagador_documento="99999999999"))
            session.commit()
        self.confirmar()
        self.assertEqual(self.registro()["pagador"]["email"], "buyer@example.test")

    def test_busca_paginacao_limites_e_registro_inexistente(self):
        self.confirmar()
        registro = self.registro()
        self.assertEqual(self.listar(pedido_id=self.pedido_id).json()["registros"][0]["id"], registro["id"])
        self.assertEqual(self.listar(pedido_id=self.pedido_id + 1).json()["registros"], [])
        self.assertEqual(self.listar(antes_de=registro["id"]).json()["registros"], [])
        for params in [{"limite": 101}, {"limite": 0}, {"antes_de": 0}, {"pedido_id": -1}]:
            self.assertEqual(self.listar(**params).status_code, 422)
        self.assertEqual(self.client.get("/dono/retiradas/999999", headers=self.owner_headers).status_code, 404)
        self.assertEqual(self.client.delete(f'/dono/retiradas/{registro["id"]}', headers=self.owner_headers).status_code, 405)

    def test_checkout_persiste_dados_para_webhook_e_log_sem_expor_na_resposta(self):
        with self.Session() as session:
            session.query(TentativaPagamento).delete()
            pedido = session.get(Pedido, self.pedido_id)
            pedido.status_pagamento, pedido.codigo_retirada, pedido.id_pagamento_externo = "aguardando_pagamento", None, None
            session.commit()
        chave = str(uuid.uuid4())
        body = {"uuid_client": self.uuid_cliente, "tentativa_id": chave, "metodo": "pix",
                "payer": {"email": "novo@example.test", "identification": {"type": "CNPJ", "number": "12345678000199"}}}
        order = {"id": "ORDNEW", "total_amount": "12.50", "status": "created", "status_detail": "waiting_payment",
                 "external_reference": f"supbar-{self.pedido_id}-{chave}", "transactions": {"payments": []}}
        with patch.object(self.checkout.requests, "post", return_value=Mock(status_code=201, json=lambda: order)):
            resposta = self.client.post(f"/pedido/{self.pedido_id}/pagamento", json=body)
        self.assertEqual(resposta.status_code, 200, resposta.text)
        self.assertNotIn("novo@example.test", resposta.text)
        self.assertNotIn("12345678000199", resposta.text)
        self.checkout.receber_order_transparente({**order, "status": "processed", "status_detail": "accredited"})
        with self.Session() as session:
            self.codigo = session.get(Pedido, self.pedido_id).codigo_retirada
        self.confirmar()
        registro = self.registro()
        self.assertEqual(registro["pagador"], {"email": "novo@example.test", "documento_tipo": "CNPJ", "documento": "**********0199"})

    def test_migracao_repetida_preserva_pedidos_e_tentativas_antigas(self):
        with self.engine.begin() as connection:
            for campo in ["pagador_email", "pagador_documento_tipo", "pagador_documento"]:
                connection.execute(text(f"ALTER TABLE tentativas_pagamento DROP COLUMN {campo}"))
            connection.execute(text("DROP TABLE registros_retirada"))
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        with self.Session() as session:
            self.assertEqual(session.get(Pedido, self.pedido_id).total, Decimal("12.50"))
            tentativa = session.query(TentativaPagamento).one()
            self.assertEqual(tentativa.estado, "pago")
            self.assertIsNone(tentativa.pagador_email)
        self.assertIn("registros_retirada", inspect(self.engine).get_table_names())
