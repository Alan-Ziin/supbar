import re
import secrets
import unicodedata

from pwdlib import PasswordHash

protetor_senha = PasswordHash.recommended()

PALAVRAS = (
    "abacate abacaxi amora areia aveia azul bambu barco "
    "brisa cacau cacto caju canela campo canto cedro "
    "cereja chuva claro concha coral cravo doce duna "
    "estrela farol figo flor folha fogo fonte fruta "
    "gelo goiaba grama ilha jade jardim lago lima "
    "lua manga mar mel milho monte nuvem onda "
    "ouro pedra peixe pera pinho pipa praia ramo "
    "rio rosa sol terra trigo uva vale vento"
).split()


def gerar_senha_bartender():
    palavras = [secrets.choice(PALAVRAS) for _ in range(6)]
    numeros = f"{secrets.randbelow(1_000_000):06d}"
    return "-".join([*palavras, numeros])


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