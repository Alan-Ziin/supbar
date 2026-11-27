"""Indicadores e ciclos de festas, sem dados ou serviços de produção.

FESTAS_TEST_POSTGRES=1 usa somente o banco descartável local, porta 55445.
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
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import (
    Base, Bartender, Cardapio, Client, FestaVendas, ItemPedido, Pedido,
    SessaoBartender, SessaoDono, TentativaPagamento,
)


class FestasTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.postgres = os.getenv("FESTAS_TEST_POSTGRES") == "1"
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "APP_ENV": "production",
            "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        }, clear=True)
        cls.env.start()
        cls.engine = (create_engine("postgresql+psycopg2://postgres@127.0.0.1:55445/supbar_festas_test")
                      if cls.postgres else create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.router = importlib.import_module("src.routers.festas")
        cls.service = importlib.import_module("src.services.festas")
        cls.sessions = importlib.import_module("src.sessoes")
        cls.app = FastAPI()
        cls.app.include_router(cls.router.router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.now = datetime(2026, 11, 27, 23, 0, tzinfo=timezone.utc)
        self.start = self.now - timedelta(hours=3)
        self.clock = patch.object(self.service, "agora_utc", side_effect=lambda: self.now)
        self.route_clock = patch.object(self.router, "agora_utc", side_effect=lambda: self.now)
        self.clock.start()
        self.route_clock.start()
        self.client = TestClient(self.app)
        self.owner = {"X-API-Key": "owner-unit-only"}
        with self.Session() as session:
            cliente = Client(uuid=str(uuid.uuid4()))
            produto = Cardapio(nome="Água mineral", preco=Decimal("99.00"), tipo="Bebidas", disponivel=True)
            session.add_all([cliente, produto])
            session.commit()
            self.client_id, self.product_id = cliente.id, produto.id

    def tearDown(self):
        self.client.close()
        self.route_clock.stop()
        self.clock.stop()
        Base.metadata.drop_all(self.engine)

    def create(self, inicio=None, **changes):
        body = {"id": str(uuid.uuid4()), "nome": "Festa de teste"}
        if inicio is not None:
            body["inicio_em"] = inicio.isoformat()
        body.update(changes)
        return self.client.post("/dono/festas", headers=self.owner, json=body)

    def report(self, id):
        return self.client.get(f"/dono/festas/{id}/dashboard", headers=self.owner)

    def sale(self, paid, price="6.25", qty=2, status="pago", pickup="criado", method="pix", created=None):
        with self.Session() as session:
            order = Pedido(client_id=self.client_id, status=pickup, status_pagamento=status,
                           total=Decimal(price) * qty, pago_em=paid, created_at=created or self.start)
            session.add(order)
            session.flush()
            session.add(ItemPedido(pedido_id=order.id, item_cardapio=self.product_id,
                                   quantidade=qty, preco_unitario=Decimal(price)))
            if method:
                session.add(TentativaPagamento(id=str(uuid.uuid4()), pedido_id=order.id,
                                               metodo=method, fingerprint="a" * 64, estado="pago"))
            session.commit()
            return order.id

    def test_inicio_imediato_usa_relogio_do_servidor_e_persiste(self):
        result = self.create()
        self.assertEqual(result.status_code, 201, result.text)
        festa = result.json()
        self.assertEqual(festa["estado"], "em_andamento")
        self.assertEqual(datetime.fromisoformat(festa["inicio_em"]), self.now)
        listing = self.client.get("/dono/festas", headers=self.owner)
        self.assertEqual(listing.headers["cache-control"], "no-store")
        self.assertEqual(listing.json()["aberta"]["id"], festa["id"])
        self.assertEqual(listing.json()["total"], 1)
        with self.Session() as session:
            self.assertEqual(session.query(FestaVendas).count(), 1)

    def test_agendada_oculta_dados_ate_horario_inclusive_sem_pagina_aberta(self):
        futuro = self.now + timedelta(hours=1)
        id = self.create(futuro).json()["id"]
        self.sale(self.now - timedelta(minutes=10))
        response = self.report(id)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertIsNone(response.json()["resumo"])
        self.assertEqual(response.json()["produtos"], [])
        self.now = futuro + timedelta(seconds=1)
        self.sale(futuro)
        result = self.report(id).json()
        self.assertEqual(result["festa"]["estado"], "em_andamento")
        self.assertEqual(result["resumo"]["pedidos_pagos"], 1)

    def test_total_por_pagamento_sem_contar_pendente_retired_duas_vezes_ou_preco_atual(self):
        id = self.create(self.start).json()["id"]
        self.sale(self.start - timedelta(microseconds=1))
        self.sale(self.start, created=self.start - timedelta(days=1))
        self.sale(self.start + timedelta(minutes=30), price="10.10", qty=1, pickup="retirado", method="cartao")
        self.sale(self.start + timedelta(hours=1), price="0.15", qty=3, method=None)
        self.sale(self.start + timedelta(hours=2), status="aguardando_pagamento")
        self.sale(None)
        self.sale(self.now + timedelta(seconds=1))
        result = self.report(id).json()
        self.assertEqual(result["resumo"], {"vendas_brutas": "23.05", "pedidos_pagos": 3,
            "ticket_medio": "7.68", "unidades_vendidas": 6, "pedidos_retirados": 1, "aguardando_retirada": 2})
        self.assertEqual(result["produtos"][0]["total"], "23.05")
        self.assertEqual(result["produtos"][0]["quantidade"], 6)
        self.assertEqual(sum(x["pedidos"] for x in result["por_horario"]), 3)
        self.assertEqual(sum(Decimal(x["total"]) for x in result["por_horario"]), Decimal("23.05"))
        self.assertEqual({p["metodo"] for p in result["pagamentos"]}, {"pix", "cartao", "nao_informado"})
        self.assertNotIn("pagador", str(result))

    def test_encerramento_idempotente_e_limite_exclusivo_entre_festas(self):
        id = self.create(self.start).json()["id"]
        self.sale(self.now - timedelta(microseconds=1))
        self.sale(self.now)
        response = self.client.post(f"/dono/festas/{id}/encerrar", headers=self.owner)
        self.assertEqual(response.status_code, 200)
        end = response.json()["fim_em"]
        self.now += timedelta(minutes=10)
        again = self.client.post(f"/dono/festas/{id}/encerrar", headers=self.owner)
        self.assertEqual(again.json()["fim_em"], end)
        self.assertEqual(self.report(id).json()["resumo"]["pedidos_pagos"], 1)
        other = self.create(datetime.fromisoformat(end)).json()["id"]
        self.assertEqual(self.report(other).json()["resumo"]["pedidos_pagos"], 1)
        self.assertEqual(self.client.get("/dono/festas", headers=self.owner).json()["total"], 2)

    def test_varias_tentativas_nao_multiplicam_vendas_e_usam_apenas_a_ultima_paga(self):
        id = self.create(self.start).json()["id"]
        pedido_id = self.sale(self.start, method="pix")
        with self.Session() as session:
            original = session.query(TentativaPagamento).filter_by(pedido_id=pedido_id).one()
            original.criado_em = self.start
            for index, (method, state) in enumerate([("cartao", "pago"), ("apple_pay", "recusado")], 1):
                session.add(TentativaPagamento(id=str(uuid.uuid4()), pedido_id=pedido_id,
                    metodo=method, fingerprint="b" * 64, estado=state,
                    criado_em=self.start + timedelta(minutes=index)))
            session.commit()
        result = self.report(id).json()
        self.assertEqual(result["resumo"]["pedidos_pagos"], 1)
        self.assertEqual(result["resumo"]["vendas_brutas"], "12.50")
        self.assertEqual(result["resumo"]["unidades_vendidas"], 2)
        self.assertEqual(result["pagamentos"], [{"metodo": "cartao", "pedidos": 1, "total": "12.50"}])

    def test_ranking_limita_dez_produtos_sem_limitar_totais(self):
        id = self.create(self.start).json()["id"]
        with self.Session() as session:
            order = Pedido(client_id=self.client_id, total=Decimal("78.00"),
                status="criado", status_pagamento="pago", pago_em=self.start)
            session.add(order)
            session.flush()
            for quantity in range(1, 13):
                item = Cardapio(nome=f"Item {quantity}", preco=Decimal("99.00"), tipo="Outros", disponivel=True)
                session.add(item)
                session.flush()
                session.add(ItemPedido(pedido_id=order.id, item_cardapio=item.id,
                    quantidade=quantity, preco_unitario=Decimal("1.00")))
            session.commit()
        result = self.report(id).json()
        self.assertEqual(result["resumo"]["vendas_brutas"], "78.00")
        self.assertEqual(result["resumo"]["unidades_vendidas"], 78)
        self.assertEqual(len(result["produtos"]), 10)
        self.assertEqual([p["quantidade"] for p in result["produtos"]], list(range(12, 2, -1)))

    def test_repetir_criacao_com_mesmo_id_nao_duplica_nem_muda_inicio(self):
        body = {"id": str(uuid.uuid4()), "nome": "Festa estável"}
        first = self.create(**body)
        self.now += timedelta(minutes=1)
        second = self.create(**body)
        self.assertEqual(first.json(), second.json())
        self.assertEqual(self.create(**{**body, "nome": "Diferente"}).status_code, 409)
        self.assertEqual(self.client.get("/dono/festas", headers=self.owner).json()["total"], 1)

    def test_nao_permite_periodo_aberto_duplicado_ou_sobreposto_ao_historico(self):
        id = self.create(self.start).json()["id"]
        self.assertEqual(self.create().status_code, 409)
        self.client.post(f"/dono/festas/{id}/encerrar", headers=self.owner)
        self.assertEqual(self.create(self.start + timedelta(minutes=1)).status_code, 409)

    def test_edicao_so_do_agendamento_com_versao_e_cancelamento_idempotente(self):
        inicio = self.now + timedelta(days=1)
        festa = self.create(inicio).json()
        body = {"nome": "Nome atualizado", "inicio_em": (inicio + timedelta(hours=1)).isoformat(), "versao": 0}
        result = self.client.post(f'/dono/festas/{festa["id"]}/editar', headers=self.owner, json=body)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["versao"], 1)
        self.assertEqual(self.client.post(f'/dono/festas/{festa["id"]}/editar', headers=self.owner, json=body).status_code, 409)
        self.assertEqual(self.client.post(f'/dono/festas/{festa["id"]}/encerrar', headers=self.owner).status_code, 409)
        path = f'/dono/festas/{festa["id"]}/cancelar'
        self.assertEqual(self.client.post(path, headers=self.owner).json()["estado"], "cancelada")
        self.assertEqual(self.client.post(path, headers=self.owner).status_code, 200)
        self.assertIsNone(self.report(festa["id"]).json()["resumo"])
        self.assertEqual(self.create().status_code, 201)

    def test_nao_edita_inicio_de_festa_iniciada_nem_cancela_historico(self):
        festa = self.create(self.start).json()
        path = f'/dono/festas/{festa["id"]}'
        body = {"nome": "Outro", "inicio_em": self.now.isoformat(), "versao": 0}
        self.assertEqual(self.client.post(path + "/editar", headers=self.owner, json=body).status_code, 409)
        self.assertEqual(self.client.post(path + "/cancelar", headers=self.owner).status_code, 409)

    def test_datas_com_fuso_obrigatorio_e_nomes_limites(self):
        for changes in [{"nome": "   "}, {"nome": "x" * 121}, {"inicio_em": "2026-11-28T20:00:00"}, {"id": "invalido"}, {"campo_extra": True}]:
            self.assertEqual(self.create(**changes).status_code, 422, changes)
        local = datetime(2026, 11, 27, 17, 0, tzinfo=timezone(timedelta(hours=-3)))
        result = self.create(local)
        self.assertEqual(result.status_code, 201)
        self.assertEqual(datetime.fromisoformat(result.json()["inicio_em"]), self.start)

    def test_vazio_tem_zeros_e_periodo_longo_limita_grafico(self):
        id = self.create(self.now - timedelta(days=200)).json()["id"]
        report = self.report(id).json()
        self.assertEqual(report["resumo"]["vendas_brutas"], "0.00")
        self.assertEqual(report["resumo"]["ticket_medio"], "0.00")
        self.assertLessEqual(len(report["por_horario"]), 48)

    def test_precos_de_pedidos_preservados_com_produto_excluido_e_limite_de_itens(self):
        id = self.create(self.start).json()["id"]
        self.sale(self.start)
        with self.Session() as session:
            session.get(Cardapio, self.product_id).excluido = True
            session.commit()
        self.assertEqual(self.report(id).json()["produtos"][0]["total"], "12.50")

    def test_rotas_exigem_dono_e_aceitam_sessao_bearer_sem_dados_pessoais(self):
        festa = self.create(self.start).json()
        id = festa["id"]
        paths = [("get", "/dono/festas"), ("get", f"/dono/festas/{id}/dashboard"),
                 ("post", "/dono/festas"), ("post", f"/dono/festas/{id}/encerrar"),
                 ("post", f"/dono/festas/{id}/cancelar"), ("post", f"/dono/festas/{id}/editar")]
        with self.Session() as session:
            bartender = Bartender(nome="Pessoa", sobrenome="Teste", login="teste.1", senha_hash="dummy", ativo=True)
            session.add(bartender)
            session.flush()
            session.add(SessaoBartender(token_hash=self.sessions.hash_token("b" * 43), bartender_id=bartender.id, expira_em=datetime.now(timezone.utc) + timedelta(hours=1)))
            session.add(SessaoDono(token_hash=self.sessions.hash_token("o" * 43), chave_hash=self.sessions.hash_token("owner-unit-only"), expira_em=datetime.now(timezone.utc) + timedelta(hours=1)))
            session.commit()
        for headers in [{}, {"X-API-Key": "bar-unit-only"}, {"Authorization": "Bearer " + "b" * 43}]:
            for method, path in paths:
                self.assertEqual(getattr(self.client, method)(path, headers=headers).status_code, 401)
        result = self.client.get(f"/dono/festas/{id}/dashboard", headers={"Authorization": "Bearer " + "o" * 43})
        self.assertEqual(result.status_code, 200, result.text)

    def test_paginacao_e_id_inexistente(self):
        for i in range(3):
            id = self.create(self.now - timedelta(minutes=1), nome=f"Festa {i}").json()["id"]
            self.client.post(f"/dono/festas/{id}/encerrar", headers=self.owner)
            self.now += timedelta(hours=2)
        result = self.client.get("/dono/festas?pagina=2&limite=2", headers=self.owner)
        self.assertEqual(len(result.json()["festas"]), 1)
        self.assertFalse(result.json()["tem_proxima"])
        self.assertEqual(self.report(str(uuid.uuid4())).status_code, 404)

    def test_duas_criacoes_concorrentes_apenas_uma_janela_aberta(self):
        if not self.postgres:
            self.skipTest("Concorrência exige PostgreSQL descartável.")
        def create(_):
            with TestClient(self.app) as client:
                return client.post("/dono/festas", headers=self.owner, json={"id": str(uuid.uuid4()), "nome": "Concorrente"}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(create, range(2))), [201, 409])
        with self.Session() as session:
            self.assertEqual(session.query(FestaVendas).count(), 1)
