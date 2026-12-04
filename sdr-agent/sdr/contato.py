"""Telefones brasileiros, e-mails e links de contato (WhatsApp / e-mail)."""

from __future__ import annotations

import re
from urllib.parse import quote

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


def normalizar_telefone(bruto: str | None) -> str:
    """Devolve o telefone no formato 55DDNNNNNNNN(N) ou "" se não for um número BR válido.

    Aceita "+55 (11) 98765-4321", "11987654321", "011 98765-4321", "0xx11 ..." etc.
    """
    if not bruto:
        return ""
    digitos = re.sub(r"\D", "", str(bruto))
    if digitos.startswith("55") and len(digitos) in (12, 13):
        resto = digitos[2:]
    else:
        # remove zeros de discagem (0 11 ..., 0 xx 11 ...): até sobrar 10 ou 11 dígitos
        resto = digitos.lstrip("0")
        if len(resto) in (12, 13) and not resto.startswith("55"):
            resto = resto[2:]  # código de operadora (ex.: 015, 021)
        if len(resto) in (12, 13) and resto.startswith("55"):
            resto = resto[2:]
    if len(resto) not in (10, 11):
        return ""
    ddd, numero = resto[:2], resto[2:]
    if ddd[0] == "0" or ddd[1] == "0":
        return ""
    if len(numero) == 9 and numero[0] != "9":
        return ""
    if len(numero) == 8 and numero[0] in "01":
        return ""
    return "55" + resto


def eh_celular(telefone_normalizado: str) -> bool:
    """Celular brasileiro: 55 + DDD + 9 dígitos começando com 9."""
    return len(telefone_normalizado) == 13 and telefone_normalizado[4] == "9"


def formatar_telefone(telefone_normalizado: str) -> str:
    t = telefone_normalizado
    if len(t) == 13:
        return f"({t[2:4]}) {t[4:9]}-{t[9:]}"
    if len(t) == 12:
        return f"({t[2:4]}) {t[4:8]}-{t[8:]}"
    return t


def email_valido(email: str | None) -> bool:
    return bool(email) and bool(_EMAIL_RE.match(email.strip()))


def link_whatsapp(telefone_normalizado: str, texto: str) -> str:
    if not telefone_normalizado:
        return ""
    return f"https://wa.me/{telefone_normalizado}?text={quote(texto, safe='')}"


def link_email(email: str, assunto: str, corpo: str) -> str:
    if not email_valido(email):
        return ""
    return f"mailto:{email.strip()}?subject={quote(assunto, safe='')}&body={quote(corpo, safe='')}"
