"""Fontes de leads: Google Maps (Places API "New") e planilha CSV."""

from __future__ import annotations

import csv
import hashlib
import io
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import requests

from .contato import email_valido, normalizar_telefone

PLACES_URL = "https://places.googleapis.com/v1/places:searchText"
PLACES_CAMPOS = ",".join(
    [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.nationalPhoneNumber",
        "places.internationalPhoneNumber",
        "places.websiteUri",
        "places.rating",
        "places.userRatingCount",
        "places.googleMapsUri",
        "places.businessStatus",
        "nextPageToken",
    ]
)
MAX_GOOGLE = 60  # o Google devolve no máximo 60 resultados por busca (3 páginas de 20)


class FonteDeLeadsError(Exception):
    """Erro ao buscar ou ler leads, com mensagem pronta para o usuário."""


@dataclass
class Lead:
    id: str
    nome: str
    endereco: str = ""
    telefone: str = ""  # normalizado: 55DDNNNNNNNNN ou ""
    site: str = ""
    email: str = ""
    nota_google: float | None = None
    avaliacoes: int | None = None  # None = desconhecido (ex.: veio de CSV)
    maps_url: str = ""
    status: str = "OPERATIONAL"
    origem: str = "google_maps"
    extras: dict = field(default_factory=dict)


def _id_estavel(*partes: str) -> str:
    base = "|".join(p.strip().lower() for p in partes)
    return "csv-" + hashlib.sha1(base.encode("utf-8")).hexdigest()[:16]


def lead_de_place(place: dict) -> Lead | None:
    nome = (place.get("displayName") or {}).get("text", "").strip()
    pid = place.get("id", "").strip()
    if not nome or not pid:
        return None
    telefone = normalizar_telefone(
        place.get("internationalPhoneNumber") or place.get("nationalPhoneNumber")
    )
    avaliacoes = place.get("userRatingCount")
    nota = place.get("rating")
    return Lead(
        id=pid,
        nome=nome,
        endereco=place.get("formattedAddress", ""),
        telefone=telefone,
        site=(place.get("websiteUri") or "").strip(),
        nota_google=float(nota) if isinstance(nota, (int, float)) else None,
        avaliacoes=int(avaliacoes) if isinstance(avaliacoes, int) else 0,
        maps_url=place.get("googleMapsUri", ""),
        status=place.get("businessStatus") or "OPERATIONAL",
        origem="google_maps",
    )


def buscar_google_maps(
    consulta: str,
    api_key: str,
    limite: int = 40,
    sessao: requests.Session | None = None,
    esperar: Callable[[float], None] = time.sleep,
) -> list[Lead]:
    """Busca empresas no Google Maps. `consulta` ex.: "clínica odontológica em Campinas, SP"."""
    if not api_key:
        raise FonteDeLeadsError(
            "Falta a chave do Google Maps. Coloque GOOGLE_MAPS_API_KEY no arquivo .env "
            "(veja o passo a passo no README)."
        )
    limite = max(1, min(limite, MAX_GOOGLE))
    sessao = sessao or requests.Session()
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": PLACES_CAMPOS,
    }
    corpo = {"textQuery": consulta, "languageCode": "pt-BR", "regionCode": "BR", "pageSize": 20}

    leads: list[Lead] = []
    vistos: set[str] = set()
    token = None
    for pagina in range(3):
        if token:
            esperar(2)  # o token da próxima página pode levar alguns segundos para valer
            corpo_pagina = {**corpo, "pageToken": token}
        else:
            corpo_pagina = corpo
        try:
            resp = sessao.post(PLACES_URL, json=corpo_pagina, headers=headers, timeout=30)
        except requests.RequestException as e:
            raise FonteDeLeadsError(f"Não consegui falar com o Google Maps: {e}") from e
        if resp.status_code != 200:
            raise FonteDeLeadsError(_explicar_erro_google(resp))
        dados = resp.json()
        for place in dados.get("places", []):
            lead = lead_de_place(place)
            if lead and lead.id not in vistos:
                vistos.add(lead.id)
                leads.append(lead)
                if len(leads) >= limite:
                    return leads
        token = dados.get("nextPageToken")
        if not token:
            break
    return leads


def _explicar_erro_google(resp: requests.Response) -> str:
    try:
        erro = resp.json().get("error", {})
        msg = erro.get("message", "")
        status = erro.get("status", "")
    except ValueError:
        msg, status = resp.text[:300], ""
    dica = ""
    if resp.status_code in (401, 403) or status in ("PERMISSION_DENIED", "UNAUTHENTICATED"):
        dica = (
            " Verifique se a chave está certa, se a 'Places API (New)' está ativada no "
            "Google Cloud e se o faturamento do projeto está ligado."
        )
    elif resp.status_code == 429:
        dica = " Cota do Google esgotada. Espere um pouco ou aumente a cota no Google Cloud."
    return f"Google Maps recusou a busca (HTTP {resp.status_code} {status}): {msg}.{dica}".strip()


# ---------------------------------------------------------------- CSV ----

_COLUNAS = {
    "nome": ("nome", "empresa", "razao social", "nome fantasia", "name", "company"),
    "telefone": ("telefone", "whatsapp", "celular", "fone", "phone", "tel"),
    "site": ("site", "website", "url", "web"),
    "email": ("email", "e-mail", "mail"),
    "endereco": ("endereco", "cidade", "address", "localizacao"),
}


def _normalizar_cabecalho(texto: str) -> str:
    texto = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return texto.strip().lower()


def _ler_texto(caminho: Path) -> str:
    bruto = caminho.read_bytes()
    for codificacao in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return bruto.decode(codificacao)
        except UnicodeDecodeError:
            continue
    raise FonteDeLeadsError(f"Não consegui ler {caminho.name}: codificação desconhecida.")


def carregar_csv(caminho: str | Path) -> list[Lead]:
    """Lê leads de um CSV. Precisa de uma coluna de nome; telefone, site, email e endereço são opcionais."""
    caminho = Path(caminho)
    if not caminho.exists():
        raise FonteDeLeadsError(f"Arquivo não encontrado: {caminho}")
    texto = _ler_texto(caminho)
    if not texto.strip():
        raise FonteDeLeadsError(f"{caminho.name} está vazio.")
    try:
        dialeto = csv.Sniffer().sniff(texto[:4096], delimiters=",;\t")
    except csv.Error:
        dialeto = csv.excel
    leitor = csv.DictReader(io.StringIO(texto), dialect=dialeto)
    if not leitor.fieldnames:
        raise FonteDeLeadsError(f"{caminho.name} não tem cabeçalho.")

    mapa: dict[str, str] = {}
    for coluna in leitor.fieldnames:
        if coluna is None:
            continue
        chave = _normalizar_cabecalho(coluna)
        for campo, nomes in _COLUNAS.items():
            if campo not in mapa and chave in nomes:
                mapa[campo] = coluna
    if "nome" not in mapa:
        raise FonteDeLeadsError(
            f"{caminho.name} precisa de uma coluna 'nome' (ou 'empresa'). "
            f"Colunas encontradas: {', '.join(c for c in leitor.fieldnames if c)}"
        )

    leads: list[Lead] = []
    vistos: set[str] = set()
    for linha in leitor:
        def valor(campo: str) -> str:
            coluna = mapa.get(campo)
            return (linha.get(coluna) or "").strip() if coluna else ""

        nome = valor("nome")
        if not nome:
            continue
        telefone = normalizar_telefone(valor("telefone"))
        email = valor("email")
        lead = Lead(
            id=_id_estavel(nome, telefone or email),
            nome=nome,
            endereco=valor("endereco"),
            telefone=telefone,
            site=valor("site"),
            email=email if email_valido(email) else "",
            avaliacoes=None,
            origem="csv",
        )
        if lead.id in vistos:
            continue
        vistos.add(lead.id)
        leads.append(lead)
    if not leads:
        raise FonteDeLeadsError(f"Nenhum lead com nome encontrado em {caminho.name}.")
    return leads
