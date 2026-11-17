import os

from dotenv import load_dotenv

load_dotenv()

BAR_API_KEY = os.getenv("BAR_API_KEY")
if not BAR_API_KEY:
    raise RuntimeError("BAR_API_KEY não definida no ambiente")

DONO_API_KEY = os.getenv("DONO_API_KEY")

MP_ACCESS_TOKEN = os.getenv("MP_ACCESS_TOKEN")
MP_WEBHOOK_SECRET = os.getenv("MP_WEBHOOK_SECRET")
MP_MODO_TESTE = os.getenv("MP_MODO_TESTE") == "1"
MP_EMAIL_PAGADOR = os.getenv(
    "MP_EMAIL_PAGADOR",
    "test@testuser.com",
)

DB_USER = os.getenv("DB_USER")
DB_PASSWORD = os.getenv("DB_PASSWORD")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

FRONTEND_URL = os.environ["FRONTEND_URL"]
PRODUCAO = os.getenv("APP_ENV") == "production"
# Somente a Public Key é enviada ao SDK do navegador.
MP_PUBLIC_KEY = os.getenv("MP_PUBLIC_KEY", "")
MP_APPLE_PAY_ENABLED = os.getenv("MP_APPLE_PAY_ENABLED") == "1"
MP_APPLE_MERCHANT_ID = os.getenv("MP_APPLE_MERCHANT_ID", "")
MP_APPLE_CERTIFICATE_HASH = os.getenv("MP_APPLE_CERTIFICATE_HASH", "")

# Exclusivas do backend. Nunca usar prefixo VITE_ para estas credenciais.
CLOUDINARY_CLOUD_NAME = os.getenv("CLOUDINARY_CLOUD_NAME", "")
CLOUDINARY_API_KEY = os.getenv("CLOUDINARY_API_KEY", "")
CLOUDINARY_API_SECRET = os.getenv("CLOUDINARY_API_SECRET", "")
