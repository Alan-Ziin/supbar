"""Autenticação isolada, sem serviços externos ou credenciais de produção.

python -m unittest discover -s tests -p test_sessoes_equipe.py -v
SESSOES_TEST_POSTGRES=1 usa somente o PostgreSQL descartável local na porta 55443.
"""
import importlib
import os
import sys
import types
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from models.models import Base, Bartender, SessaoBartender, SessaoDono


class SessoesEquipeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = patch.dict(os.environ, {
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "MP_ACCESS_TOKEN": "unit-only",
            "ESTOQUE_RECONCILIACAO_ATIVA": "0",
        })
        cls.env.start()
        cls.engine = (create_engine("postgresql+psycopg2://postgres:sessoes-local-only@127.0.0.1:55443/supbar_auth_test")
            if os.getenv("SESSOES_TEST_POSTGRES") == "1" else create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool))
        cls.Session = sessionmaker(cls.engine)
        db = types.ModuleType("src.database")
        db.Session, db.engine = cls.Session, cls.engine
        cls.modules = patch.dict(sys.modules, {"src.database": db})
        cls.modules.start()
        cls.config = importlib.import_module("src.config")
        from src.senhas import gerar_hash_senha
        cls.password_hash = gerar_hash_senha("Ex7!mP2a")
        from src.limites import limiter
        from slowapi import _rate_limit_exceeded_handler
        from slowapi.errors import RateLimitExceeded
        cls.app = FastAPI()
        cls.app.state.limiter = limiter
        cls.app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
        for module in ("sessoes_dono", "dono", "bartenders", "bar", "estoque", "retiradas"):
            cls.app.include_router(importlib.import_module(f"src.routers.{module}").router)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        cls.modules.stop()
        cls.env.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        with self.Session() as session:
            bartender = Bartender(nome="João", sobrenome="Silva", login="joao.silva.1", senha_hash=self.password_hash, ativo=True)
            session.add(bartender)
            session.commit()
            self.bartender_id = bartender.id
        self.client = TestClient(self.app, client=(uuid.uuid4().hex, 50000))

    def tearDown(self):
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def owner_login(self, key="owner-unit-only"):
        return self.client.post("/dono/sessoes", headers={"X-API-Key": key})

    def owner(self):
        response = self.owner_login()
        self.assertEqual(response.status_code, 200, response.text)
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    def staff(self):
        response = self.client.post("/bartenders/login", json={"login": "joao.silva.1", "senha": "Ex7!mP2a"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["expires_in"], 28800)
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    def test_owner_login_returns_only_token_type_and_eight_hour_validity(self):
        before = datetime.now(timezone.utc)
        response = self.owner_login()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["cache-control"], "no-store")
        data = response.json()
        self.assertEqual(set(data), {"access_token", "token_type", "expires_in"})
        self.assertEqual(data["token_type"], "bearer")
        self.assertEqual(data["expires_in"], 28800)
        self.assertEqual(len(data["access_token"]), 43)
        self.assertNotIn("owner-unit-only", response.text)
        with self.Session() as session:
            record = session.query(SessaoDono).one()
            self.assertNotEqual(record.token_hash, data["access_token"])
            self.assertNotEqual(record.chave_hash, "owner-unit-only")
            expires = record.expira_em.replace(tzinfo=timezone.utc) if record.expira_em.tzinfo is None else record.expira_em
            self.assertGreaterEqual(expires, before + timedelta(hours=8))
            self.assertLessEqual(expires, datetime.now(timezone.utc) + timedelta(hours=8))

    def test_owner_session_accesses_each_owner_area_and_legacy_key_remains_valid(self):
        headers = self.owner()
        for path in ("/dono/verificar", "/dono/cardapio", "/dono/estoque", "/dono/bartenders", "/dono/retiradas"):
            self.assertEqual(self.client.get(path, headers=headers).status_code, 200, path)
            self.assertEqual(self.client.get(path, headers={"X-API-Key": "owner-unit-only"}).status_code, 200, path)
            self.assertEqual(self.client.get(path).status_code, 401, path)

    def test_invalid_missing_and_unconfigured_key_do_not_create_sessions(self):
        self.assertEqual(self.owner_login("wrong").status_code, 401)
        self.assertEqual(self.client.post("/dono/sessoes").status_code, 401)
        with patch.object(self.config, "DONO_API_KEY", None):
            self.assertEqual(self.owner_login().status_code, 503)
        with self.Session() as session:
            self.assertEqual(session.query(SessaoDono).count(), 0)

    def test_invalid_logins_are_rate_limited(self):
        for _ in range(10):
            self.assertEqual(self.owner_login("wrong").status_code, 401)
        self.assertEqual(self.owner_login("wrong").status_code, 429)

    def test_role_tokens_are_not_interchangeable_and_do_not_fallback_to_key(self):
        owner, staff = self.owner(), self.staff()
        self.assertEqual(self.client.get("/dono/verificar", headers=staff).status_code, 401)
        self.assertEqual(self.client.get("/bar/verificar", headers=owner).status_code, 401)
        self.assertEqual(self.client.get("/bartenders/me", headers=owner).status_code, 401)
        self.assertEqual(self.client.get("/dono/verificar", headers={**staff, "X-API-Key": "owner-unit-only"}).status_code, 401)
        self.assertEqual(self.client.post("/dono/sessoes", headers=owner).status_code, 401)

    def test_owner_logout_revokes_only_current_owner_session(self):
        first, second, staff = self.owner(), self.owner(), self.staff()
        response = self.client.post("/dono/sessoes/sair", headers=first)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(self.client.get("/dono/verificar", headers=first).status_code, 401)
        self.assertEqual(self.client.get("/dono/verificar", headers=second).status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=staff).status_code, 200)

    def test_expired_owner_session_requires_new_login(self):
        headers = self.owner()
        with self.Session() as session:
            session.query(SessaoDono).one().expira_em = datetime.now(timezone.utc) - timedelta(seconds=1)
            session.commit()
        self.assertEqual(self.client.get("/dono/verificar", headers=headers).status_code, 401)
        self.assertEqual(self.client.get("/dono/verificar", headers=self.owner()).status_code, 200)

    def test_rotating_owner_key_invalidates_existing_tokens(self):
        headers = self.owner()
        with patch.object(self.config, "DONO_API_KEY", "new-owner-unit-only"):
            self.assertEqual(self.client.get("/dono/verificar", headers=headers).status_code, 401)
            self.assertEqual(self.owner_login().status_code, 401)
            response = self.owner_login("new-owner-unit-only")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(self.client.get("/dono/verificar", headers={"Authorization": "Bearer " + response.json()["access_token"]}).status_code, 200)

    def test_owner_can_disable_staff_and_old_session_stays_revoked_after_reactivation(self):
        owner, staff = self.owner(), self.staff()
        path = f"/dono/bartenders/{self.bartender_id}/status"
        self.assertEqual(self.client.post(path, headers=owner, json={"ativo": False}).status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=staff).status_code, 401)
        self.assertEqual(self.client.post(path, headers=owner, json={"ativo": True}).status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=staff).status_code, 401)

    def test_password_reset_still_revokes_staff_session_and_keeps_owner_session(self):
        owner, staff = self.owner(), self.staff()
        response = self.client.post(f"/dono/bartenders/{self.bartender_id}/redefinir-senha", headers=owner)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=staff).status_code, 401)
        self.assertEqual(self.client.get("/dono/verificar", headers=owner).status_code, 200)

    def test_staff_logout_and_expiration_continue_to_be_enforced(self):
        headers = self.staff()
        self.assertEqual(self.client.post("/bartenders/logout", headers=headers).status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=headers).status_code, 401)
        headers = self.staff()
        with self.Session() as session:
            session.query(SessaoBartender).one().expira_em = datetime.now(timezone.utc) - timedelta(seconds=1)
            session.commit()
        self.assertEqual(self.client.get("/bartenders/me", headers=headers).status_code, 401)

    @unittest.skipUnless(os.getenv("SESSOES_TEST_POSTGRES") == "1", "Requer PostgreSQL descartável local")
    def test_initialization_adds_owner_sessions_and_preserves_existing_staff(self):
        SessaoDono.__table__.drop(self.engine)
        with patch.multiple(self.config, DB_USER="postgres", DB_PASSWORD="sessoes-local-only", DB_HOST="127.0.0.1", DB_PORT="55443", DB_NAME="supbar_auth_test"):
            spec = importlib.util.spec_from_file_location("owner_sessions_database", "src/database.py")
            database = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(database)
            try:
                database.inicializar_banco()
                database.inicializar_banco()
            finally:
                database.engine.dispose()
        self.assertEqual(self.client.get("/dono/verificar", headers=self.owner()).status_code, 200)
        self.assertEqual(self.client.get("/bartenders/me", headers=self.staff()).status_code, 200)


if __name__ == "__main__":
    unittest.main()
