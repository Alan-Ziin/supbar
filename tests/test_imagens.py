"""Postgres local descartável; Cloudinary sempre simulado.

IMAGENS_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_imagens.py -v
Usa somente 127.0.0.1:55441/supbar_images_test e recria suas tabelas.
"""
import importlib
import io
import os
import time
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError

from models.models import Base, Cardapio, ImagemParaExcluir, ItemPedido, Pedido


def foto(formato="PNG", tamanho=(24, 32), exif=None):
    saida = io.BytesIO()
    Image.new("RGB", tamanho, "red").save(saida, format=formato, **({"exif": exif} if exif else {}))
    return saida.getvalue()


@unittest.skipUnless(os.getenv("IMAGENS_TEST_POSTGRES") == "1", "Requer Postgres local isolado")
class ImagensTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.environment = patch.dict(os.environ, {
            "DB_HOST": "127.0.0.1", "DB_PORT": "55441", "DB_NAME": "supbar_images_test",
            "DB_USER": "postgres", "DB_PASSWORD": "imagens-local-only",
            "BAR_API_KEY": "bar-unit-only", "DONO_API_KEY": "owner-unit-only",
            "FRONTEND_URL": "https://example.test", "MP_ACCESS_TOKEN": "unit-only",
            "CLOUDINARY_CLOUD_NAME": "unit-cloud", "CLOUDINARY_API_KEY": "unit-key",
            "CLOUDINARY_API_SECRET": "unit-secret",
        })
        cls.environment.start()
        cls.main = importlib.import_module("src.main")
        cls.db = importlib.import_module("src.database")
        cls.service = importlib.import_module("src.services.imagens")
        cls.engine, cls.Session = cls.db.engine, cls.db.Session
        cls.headers = {"X-API-Key": "owner-unit-only"}

    @classmethod
    def tearDownClass(cls):
        Base.metadata.drop_all(cls.engine)
        cls.engine.dispose()
        cls.environment.stop()

    def setUp(self):
        Base.metadata.create_all(self.engine)
        self.client = TestClient(self.main.app, client=(uuid.uuid4().hex, 50000))
        with self.Session() as session:
            item = Cardapio(nome="Água", preco=Decimal("6.25"), tipo="Bebidas", disponivel=True)
            session.add(item)
            session.commit()
            self.item_id = item.id
        self.calls = []
        self.upload_patch = patch.object(self.service.cloudinary.uploader, "upload", side_effect=self.provider)
        self.destroy_patch = patch.object(self.service.cloudinary.uploader, "destroy", side_effect=self.destroyed)
        self.upload = self.upload_patch.start()
        self.destroy = self.destroy_patch.start()

    def tearDown(self):
        self.upload_patch.stop()
        self.destroy_patch.stop()
        self.client.close()
        Base.metadata.drop_all(self.engine)

    def provider(self, arquivo, **kwargs):
        self.calls.append(("upload", kwargs["public_id"]))
        self.processed = arquivo.read()
        return {"public_id": kwargs["public_id"], "resource_type": "image", "format": "webp",
                "secure_url": f'https://res.cloudinary.com/{kwargs["cloud_name"]}/image/upload/v1/{kwargs["public_id"]}.webp'}

    def destroyed(self, public_id, **kwargs):
        self.calls.append(("destroy", public_id))
        self.assertTrue(kwargs["invalidate"])
        return {"result": "ok"}

    def antigo(self):
        self.old_id = f"supbar/produtos/{self.item_id}/{uuid.uuid4().hex}"
        self.old_url = f"https://res.cloudinary.com/unit-cloud/image/upload/v1/{self.old_id}.webp"
        with self.Session() as session:
            item = session.get(Cardapio, self.item_id)
            item.imagem_url, item.imagem_public_id = self.old_url, self.old_id
            session.commit()
        return self.old_url

    def enviar(self, dados=None, tipo="image/png", atual="", headers=None):
        return self.client.post(f"/dono/cardapio/{self.item_id}/imagem", headers=headers or self.headers,
            files={"arquivo": ("foto.png", foto() if dados is None else dados, tipo)},
            data={"imagem_atual": atual})

    def remover(self, atual="", headers=None):
        return self.client.post(f"/dono/cardapio/{self.item_id}/imagem/remover",
            headers=headers or self.headers, json={"imagem_atual": atual})

    def atual(self):
        with self.Session() as session:
            item = session.get(Cardapio, self.item_id)
            return item.imagem_url, item.imagem_public_id

    def liberar_limpeza(self):
        with self.Session() as session:
            for tarefa in session.query(ImagemParaExcluir).all():
                tarefa.executar_apos = datetime.now(timezone.utc) - timedelta(seconds=1)
            session.commit()

    def test_envio_assinado_otimizado_e_url_publica_sem_credenciais(self):
        result = self.enviar()
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.headers["cache-control"], "no-store")
        url, public_id = self.atual()
        self.assertEqual(result.json()["imagem_url"], url)
        self.assertRegex(public_id, rf"^supbar/produtos/{self.item_id}/[0-9a-f]{{32}}$")
        enviado = self.upload.call_args.kwargs
        self.assertEqual(enviado["api_secret"], "unit-secret")
        self.assertFalse(enviado["overwrite"])
        with Image.open(io.BytesIO(self.processed)) as imagem:
            self.assertEqual(imagem.format, "WEBP")
        publico = self.client.get("/cardapio")
        self.assertEqual(publico.json()[0]["imagem_url"], url)
        dono = self.client.get("/dono/cardapio", headers=self.headers)
        for resposta in [result, publico, dono]:
            for segredo in ["unit-secret", "unit-key", "imagem_public_id"]:
                self.assertNotIn(segredo, resposta.text)
        with self.Session() as session:
            self.assertEqual(session.query(ImagemParaExcluir).count(), 0)

    def test_orientacao_resolucao_e_metadados(self):
        exif = Image.Exif()
        exif[274], exif[270] = 6, "private-metadata"
        self.assertEqual(self.enviar(foto("JPEG", (2400, 1200), exif), "image/jpeg").status_code, 200)
        with Image.open(io.BytesIO(self.processed)) as imagem:
            self.assertEqual(imagem.size, (600, 1200))
            self.assertFalse(imagem.getexif())
        self.assertNotIn(b"private-metadata", self.processed)

    def test_png_transparente_e_webp_validos(self):
        output = io.BytesIO()
        Image.new("RGBA", (30, 30), (255, 0, 0, 100)).save(output, format="PNG")
        result = self.enviar(output.getvalue())
        self.assertEqual(result.status_code, 200)
        with Image.open(io.BytesIO(self.processed)) as imagem:
            self.assertEqual(imagem.mode, "RGBA")
        self.assertEqual(self.enviar(foto("WEBP"), "image/webp", result.json()["imagem_url"]).status_code, 200)

    def test_troca_salva_antes_de_remover_arquivo_anterior(self):
        antigo = self.antigo()
        result = self.enviar(atual=antigo)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertNotEqual(result.json()["imagem_url"], antigo)
        self.assertEqual([x[0] for x in self.calls], ["upload", "destroy"])
        self.assertEqual(self.destroy.call_args.args[0], self.old_id)

    def test_falha_de_envio_preserva_foto_e_reserva_limpeza_de_possivel_orfao(self):
        antigo = self.antigo()
        self.upload.side_effect = RuntimeError("unit-secret must never be returned")
        result = self.enviar(atual=antigo)
        self.assertEqual(result.status_code, 502)
        self.assertNotIn("unit-secret", result.text)
        self.assertEqual(self.atual(), (antigo, self.old_id))
        self.service.processar_exclusoes()
        self.destroy.assert_not_called()
        self.liberar_limpeza()
        self.service.processar_exclusoes()
        self.assertNotEqual(self.destroy.call_args.args[0], self.old_id)

    def test_resposta_invalida_do_provedor_nao_substitui_foto(self):
        antigo = self.antigo()
        self.upload.side_effect = None
        self.upload.return_value = {"public_id": "other-account/file", "resource_type": "image", "secure_url": "http://example.test/foto"}
        self.assertEqual(self.enviar(atual=antigo).status_code, 502)
        self.assertEqual(self.atual()[0], antigo)
        self.destroy.assert_not_called()

    def test_remover_foto_preserva_produto(self):
        antigo = self.antigo()
        result = self.remover(antigo)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertIsNone(result.json()["imagem_url"])
        self.assertEqual(self.atual(), (None, None))
        with self.Session() as session:
            produto = session.get(Cardapio, self.item_id)
            self.assertFalse(produto.excluido)
            self.assertTrue(produto.disponivel)
            self.assertEqual(produto.preco, Decimal("6.25"))
        self.assertEqual(self.destroy.call_args.args[0], self.old_id)

    def test_falha_de_limpeza_nao_desfaz_remocao_e_fica_na_fila(self):
        antigo = self.antigo()
        self.destroy.side_effect = RuntimeError("unit-secret")
        with self.assertLogs(self.service.logger, level="WARNING") as logs:
            self.assertEqual(self.remover(antigo).status_code, 200)
        self.assertNotIn("unit-secret", str(logs.output))
        self.assertEqual(self.atual(), (None, None))
        with self.Session() as session:
            self.assertEqual(session.query(ImagemParaExcluir).count(), 1)
        self.destroy.side_effect = self.destroyed
        self.liberar_limpeza()
        self.service.processar_exclusoes()
        with self.Session() as session:
            self.assertEqual(session.query(ImagemParaExcluir).count(), 0)

    def test_foto_alterada_em_outra_aba_impede_sobrescrever_ou_remover(self):
        self.antigo()
        self.assertEqual(self.enviar(atual="").status_code, 409)
        self.assertEqual(self.remover("").status_code, 409)
        self.upload.assert_not_called()
        self.destroy.assert_not_called()
        self.assertEqual(self.atual()[0], self.old_url)

    def test_duas_trocas_simultaneas_nao_apagam_a_foto_vencedora(self):
        antigo = self.antigo()
        def upload(*args, **kwargs):
            time.sleep(0.1)
            return self.provider(*args, **kwargs)
        self.upload.side_effect = upload
        with ThreadPoolExecutor(max_workers=2) as pool:
            resultados = list(pool.map(lambda _: self.enviar(atual=antigo).status_code, range(2)))
        self.assertEqual(sorted(resultados), [200, 409])
        self.assertEqual(self.upload.call_count, 1)
        self.assertNotEqual(self.atual()[1], self.old_id)
        self.assertEqual(self.destroy.call_args.args[0], self.old_id)

    def test_acesso_exclusivo_do_dono_antes_de_processar_arquivo(self):
        for headers in [{"X-API-Key": "bar-unit-only"}, {"Authorization": "Bearer invalid"}, {"X-API-Key": "wrong"}]:
            self.assertEqual(self.enviar(headers=headers).status_code, 401)
            self.assertEqual(self.remover(headers=headers).status_code, 401)
            self.assertEqual(self.client.post("/dono/imagens/limpar-pendentes", headers=headers).status_code, 401)
        self.assertEqual(self.client.post(f"/dono/cardapio/{self.item_id}/imagem").status_code, 401)
        self.upload.assert_not_called()
        self.destroy.assert_not_called()

    def test_arquivos_invalidos_svg_animacao_e_mime_falso(self):
        casos = [(b"<svg></svg>", "image/svg+xml", 415), (b"not an image", "image/png", 422),
                 (foto("JPEG"), "image/png", 415), (b"", "image/jpeg", 422)]
        gif = io.BytesIO()
        Image.new("RGB", (10, 10), "red").save(gif, format="GIF", save_all=True,
            append_images=[Image.new("RGB", (10, 10), "blue")], loop=0)
        casos.append((gif.getvalue(), "image/png", 415))
        for dados, tipo, status in casos:
            with self.subTest(tipo=tipo, status=status):
                self.assertEqual(self.enviar(dados, tipo).status_code, status)
        self.upload.assert_not_called()

    def test_limite_de_arquivo_e_resolucao(self):
        self.assertEqual(self.enviar(b"x" * (5 * 1024 * 1024 + 1)).status_code, 413)
        self.assertEqual(self.enviar(foto(tamanho=(5000, 5000))).status_code, 413)
        self.upload.assert_not_called()

    def test_limite_do_corpo_com_content_length_e_com_stream(self):
        url = f"/dono/cardapio/{self.item_id}/imagem"
        headers = {**self.headers, "Content-Type": "multipart/form-data; boundary=test", "Content-Length": str(6 * 1024 * 1024)}
        self.assertEqual(self.client.post(url, headers=headers, content=b"short").status_code, 413)
        headers.pop("Content-Length")
        corpo = (b"x" * (1024 * 1024) for _ in range(6))
        self.assertEqual(self.client.post(url, headers=headers, content=corpo).status_code, 413)
        self.upload.assert_not_called()

    def test_formulario_campos_duplicados_e_rota_json_nao_aceitos(self):
        url = f"/dono/cardapio/{self.item_id}/imagem"
        self.assertEqual(self.client.post(url, headers=self.headers, json={"arquivo": "http://example.test"}).status_code, 415)
        result = self.client.post(url, headers=self.headers, files=[("arquivo", ("one.png", foto(), "image/png")),
            ("arquivo", ("two.png", foto(), "image/png"))], data={"imagem_atual": ""})
        self.assertEqual(result.status_code, 400)
        self.assertEqual(self.client.post(url, headers=self.headers, files={"arquivo": ("one.png", foto(), "image/png")}).status_code, 422)
        self.upload.assert_not_called()

    def test_configuracao_ausente_nao_afeta_cardapio_nem_remocao_local(self):
        antigo = self.antigo()
        with patch.object(self.service.config, "CLOUDINARY_API_SECRET", ""):
            self.assertEqual(self.enviar(atual=antigo).status_code, 503)
            self.assertEqual(self.client.get("/cardapio").status_code, 200)
            self.assertEqual(self.remover(antigo).status_code, 200)
        self.upload.assert_not_called()
        self.destroy.assert_not_called()

    def test_produto_excluido_nao_recebe_nova_foto_e_pedidos_preservados(self):
        antigo = self.antigo()
        with self.Session() as session:
            pedido = Pedido(total=Decimal("6.25"), status="criado", status_pagamento="pago")
            session.add(pedido)
            session.flush()
            session.add(ItemPedido(pedido_id=pedido.id, item_cardapio=self.item_id, quantidade=1, preco_unitario=Decimal("6.25")))
            session.commit()
        result = self.client.post(f"/dono/cardapio/{self.item_id}/excluir", headers=self.headers)
        self.assertEqual(result.json(), {"id": self.item_id, "excluido": True})
        self.assertEqual(self.atual(), (None, None))
        self.assertEqual(self.enviar(atual=antigo).status_code, 404)
        self.assertEqual(self.remover(antigo).status_code, 404)
        self.upload.assert_not_called()
        with self.Session() as session:
            self.assertEqual(session.query(ItemPedido).one().produto.nome, "Água")

    def test_fila_nunca_remove_foto_referenciada_ou_arquivo_de_outro_cloud(self):
        self.antigo()
        with self.Session() as session:
            session.add_all([
                ImagemParaExcluir(cloud_name="unit-cloud", public_id=self.old_id, executar_apos=datetime.now(timezone.utc)),
                ImagemParaExcluir(cloud_name="other-cloud", public_id=f"supbar/produtos/99/{uuid.uuid4().hex}", executar_apos=datetime.now(timezone.utc)),
            ])
            session.commit()
        self.service.processar_exclusoes()
        self.destroy.assert_not_called()
        with self.Session() as session:
            self.assertEqual(session.query(ImagemParaExcluir).one().cloud_name, "other-cloud")

    def test_falha_de_commit_preserva_foto_anterior_e_reserva_persistida(self):
        antigo = self.antigo()
        original = self.Session
        commits = []
        def factory():
            session = original()
            commit = session.commit
            def falhar():
                commits.append(1)
                if len(commits) == 2:
                    raise SQLAlchemyError("Simulated database failure")
                return commit()
            session.commit = falhar
            return session
        with patch.object(self.service, "Session", side_effect=factory):
            self.assertEqual(self.enviar(atual=antigo).status_code, 503)
        self.assertEqual(self.atual()[0], antigo)
        self.liberar_limpeza()
        self.service.processar_exclusoes()
        self.assertNotEqual(self.destroy.call_args.args[0], self.old_id)

    def test_inicializacao_repetida_cria_fila_sem_perder_foto(self):
        antigo = self.antigo()
        with self.engine.begin() as connection:
            connection.execute(text("DROP TABLE imagens_para_excluir"))
        self.db.inicializar_banco()
        self.db.inicializar_banco()
        self.assertIn("imagens_para_excluir", inspect(self.engine).get_table_names())
        self.assertEqual(self.atual()[0], antigo)
