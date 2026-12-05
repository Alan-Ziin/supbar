from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Identificacao(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["CPF", "CNPJ"]
    number: str = Field(pattern=r"^[0-9]{11}([0-9]{3})?$", max_length=14)

    @model_validator(mode="after")
    def conferir_tamanho(self):
        if len(self.number) != (11 if self.type == "CPF" else 14):
            raise ValueError("Documento inválido")
        return self


class Pagador(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    identification: Identificacao


class ConsultarPagamento(BaseModel):
    model_config = ConfigDict(extra="forbid")
    uuid_client: UUID


class EstadoPagamento(ConsultarPagamento):
    atualizar: bool = False


class NovoPagamento(ConsultarPagamento):
    tentativa_id: UUID
    metodo: Literal["pix", "cartao", "apple_pay"]
    payer: Pagador
    device_id: str | None = Field(default=None, min_length=1, max_length=256,
                                  pattern=r"^[\x21-\x7e]+$")
    token: str | None = Field(default=None, min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    payment_method_id: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[a-z0-9_]+$")
    # Operação no balcão: somente à vista nesta primeira versão.
    installments: Literal[1] = 1

    @model_validator(mode="after")
    def conferir_metodo(self):
        if self.metodo == "pix":
            if self.token is not None or self.payment_method_id is not None:
                raise ValueError("Pix não recebe token de cartão")
        elif not self.token or not self.payment_method_id:
            raise ValueError("Token e bandeira são obrigatórios")
        if self.metodo == "apple_pay" and self.payment_method_id not in ("visa", "master"):
            raise ValueError("Bandeira incompatível com Apple Pay")
        return self
