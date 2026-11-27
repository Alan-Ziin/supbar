"""Migração e registro das rotas no PostgreSQL descartável local (porta 55445)."""
import importlib
import os
import unittest
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import text


@unittest.skipUnless(os.getenv("FESTAS_TEST_POSTGRES") == "1", "Exige PostgreSQL descartável local.")
class FestasStartupTests(unittest.TestCase):
    def test_inicializacao_aditiva_idempotente_e_rotas_registradas(self):
        # Não carrega .env nem conecta serviços externos, inclusive em produção.
        env = {
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "APP_ENV": "production",
            "ESTOQUE_RECONCILIACAO_ATIVA": "0", "DB_USER": "postgres",
            "DB_HOST": "127.0.0.1", "DB_PORT": "55445", "DB_NAME": "supbar_festas_test",
        }
        with patch.dict(os.environ, env, clear=True), patch("dotenv.load_dotenv", return_value=False):
            main = importlib.import_module("src.main")
            db = importlib.import_module("src.database")
            models = importlib.import_module("models.models")
            try:
                with TestClient(main.app) as client:
                    self.assertEqual(client.get("/dono/festas").status_code, 401)
                    headers = {"X-API-Key": "owner-unit-only"}
                    response = client.post("/dono/festas", headers=headers, json={
                        "id": str(uuid.uuid4()), "nome": "Teste de inicialização",
                    })
                    self.assertEqual(response.status_code, 201, response.text)
                    id = response.json()["id"]
                    db.inicializar_banco()
                    db.inicializar_banco()
                    report = client.get(f"/dono/festas/{id}/dashboard", headers=headers)
                    self.assertEqual(report.status_code, 200, report.text)
                    self.assertEqual(report.json()["resumo"]["vendas_brutas"], "0.00")
                    self.assertEqual(client.get("/dono/festas", headers=headers).json()["total"], 1)
                    with db.engine.connect() as connection:
                        self.assertIsNotNone(connection.execute(text(
                            "SELECT indexname FROM pg_indexes WHERE indexname='ix_pedidos_dashboard_pago'"
                        )).scalar())
            finally:
                models.Base.metadata.drop_all(db.engine)
                db.engine.dispose()
