import re
import secrets
import unicodedata
import string

from pwdlib import PasswordHash

protetor_senha = PasswordHash.recommended()

def gerar_senha_bartender():
    simbolos = "!@#$%&*?"
    caracteres = string.ascii_letters + string.digits + simbolos

    while True:
        senha = "".join(
            secrets.choice(caracteres)
            for _ in range(8)
        )

        if (
            any(c in string.ascii_uppercase for c in senha)
            and any(c in string.ascii_lowercase for c in senha)
            and any(c in string.digits for c in senha)
            and any(c in simbolos for c in senha)
        ):
            return senha


def gerar_hash_senha(senha):
    return protetor_senha.hash(senha)


def verificar_senha(senha, senha_hash):
    return protetor_senha.verify(senha, senha_hash)


def base_login_bartender(nome, sobrenome):
    texto = f"{nome.split()[0]}.{sobrenome.split()[-1]}"
    texto = unicodedata.normalize("NFKD", texto)
    texto = texto.encode("ascii", "ignore").decode().lower()
    texto = re.sub(r"[^a-z0-9.]", "", texto)

    return texto[:100].strip(".") or "bartender"