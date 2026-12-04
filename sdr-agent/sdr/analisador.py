"""Análise rápida do site de cada lead: o que a agência pode melhorar."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
LIMITE_BYTES = 3_000_000
SITE_LENTO_S = 4.0

# Links que não são um site próprio da empresa
_REDES_SOCIAIS = (
    "instagram.com", "facebook.com", "fb.com", "linktr.ee", "wa.me",
    "whatsapp.com", "tiktok.com", "youtube.com", "twitter.com", "x.com",
    "linkedin.com", "bio.link", "beacons.ai", "ifood.com.br", "goo.gl", "g.page",
    "business.site", "sites.google.com",
)

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
_EMAIL_IGNORAR = (
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", "sentry", "wixpress",
    "example.", "exemplo.", "seudominio", "seuemail", "email.com", "domain.com",
    "@2x", "godaddy", "cloudflare",
)
_ANO_RE = re.compile(r"(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})", re.I)


@dataclass
class RelatorioSite:
    url: str = ""
    tem_site: bool = False
    rede_social: str = ""  # quando o "site" é só um Instagram/Linktree etc.
    online: bool = False
    status_http: int | None = None
    https: bool = False
    tempo_s: float | None = None
    mobile: bool = False
    titulo: str = ""
    descricao: str = ""
    pixel_meta: bool = False
    google_analytics: bool = False
    google_ads: bool = False
    whatsapp_no_site: bool = False
    instagram: str = ""
    plataforma: str = ""
    ano_copyright: int | None = None
    emails: list[str] = field(default_factory=list)
    erro: str = ""


def normalizar_url(url: str) -> str:
    url = (url or "").strip()
    if not url:
        return ""
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url.lstrip("/")
    return url


def eh_rede_social(url: str) -> bool:
    host = urlparse(url).netloc.lower()
    host = host[4:] if host.startswith("www.") else host
    host = host.split(":")[0]
    return any(host == r or host.endswith("." + r) for r in _REDES_SOCIAIS)


def _baixar(url: str, sessao: requests.Session, timeout: float) -> tuple[requests.Response, bytes, float]:
    inicio = time.monotonic()
    resp = sessao.get(
        url,
        timeout=timeout,
        allow_redirects=True,
        stream=True,
        headers={"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"},
    )
    try:
        corpo = bytearray()
        for pedaco in resp.iter_content(65536):
            corpo.extend(pedaco)
            if len(corpo) >= LIMITE_BYTES:
                break
    finally:
        resp.close()
    return resp, bytes(corpo), time.monotonic() - inicio


def _decodificar(resp: requests.Response, corpo: bytes) -> str:
    codificacao = resp.encoding
    if not codificacao or codificacao.lower() == "iso-8859-1":
        # requests assume ISO-8859-1 quando o servidor não informa; o HTML costuma dizer o certo
        meta = re.search(rb'charset=["\']?([A-Za-z0-9_-]+)', corpo[:4096])
        codificacao = meta.group(1).decode("ascii", "ignore") if meta else "utf-8"
    try:
        return corpo.decode(codificacao, errors="replace")
    except LookupError:
        return corpo.decode("utf-8", errors="replace")


def analisar_site(url: str, sessao: requests.Session | None = None, timeout: float = 15) -> RelatorioSite:
    rel = RelatorioSite(url=(url or "").strip())
    url = normalizar_url(url)
    if not url:
        return rel
    if eh_rede_social(url):
        rel.rede_social = url
        if "instagram.com" in url.lower():
            rel.instagram = url
        return rel  # tem_site continua False: não há site próprio

    rel.tem_site = True
    sessao = sessao or requests.Session()
    tentativas = [url]
    if url.lower().startswith("https://"):
        tentativas.append("http://" + url[len("https://"):])

    ultimo_erro = ""
    for tentativa in tentativas:
        try:
            resp, corpo, tempo = _baixar(tentativa, sessao, timeout)
        except requests.exceptions.SSLError:
            ultimo_erro = "certificado de segurança (HTTPS) inválido"
            continue
        except requests.exceptions.Timeout:
            ultimo_erro = f"não respondeu em {timeout:.0f}s"
            continue
        except requests.RequestException as e:
            ultimo_erro = f"não abriu ({e.__class__.__name__})"
            continue
        rel.status_http = resp.status_code
        rel.tempo_s = round(tempo, 2)
        rel.https = resp.url.lower().startswith("https://")
        if resp.status_code >= 400:
            ultimo_erro = f"erro HTTP {resp.status_code}"
            continue
        rel.online = True
        rel.erro = ""
        _ler_html(rel, _decodificar(resp, corpo))
        return rel

    rel.online = False
    rel.erro = ultimo_erro or "não abriu"
    return rel


def _ler_html(rel: RelatorioSite, html: str) -> None:
    sopa = BeautifulSoup(html, "html.parser")
    baixo = html.lower()

    if sopa.title and sopa.title.string:
        rel.titulo = " ".join(sopa.title.string.split())[:150]
    descricao = sopa.find("meta", attrs={"name": re.compile("^description$", re.I)})
    if descricao and descricao.get("content"):
        rel.descricao = " ".join(descricao["content"].split())[:300]

    rel.mobile = sopa.find("meta", attrs={"name": re.compile("^viewport$", re.I)}) is not None
    rel.pixel_meta = "fbq(" in baixo or "connect.facebook.net" in baixo
    rel.google_analytics = any(
        s in baixo for s in ("googletagmanager.com", "google-analytics.com", "gtag(")
    )
    rel.google_ads = bool(re.search(r"\baw-\d{6,}", baixo))
    rel.whatsapp_no_site = any(
        s in baixo for s in ("wa.me/", "api.whatsapp.com", "web.whatsapp.com", "whatsapp://")
    )

    for a in sopa.find_all("a", href=True):
        href = a["href"].strip()
        if not rel.instagram and "instagram.com/" in href.lower():
            rel.instagram = href.split("?")[0]

    if "wp-content" in baixo or "wordpress" in baixo:
        rel.plataforma = "WordPress"
    elif "wix.com" in baixo or "wixstatic" in baixo:
        rel.plataforma = "Wix"
    elif "cdn.shopify" in baixo:
        rel.plataforma = "Shopify"
    elif "squarespace" in baixo:
        rel.plataforma = "Squarespace"
    elif "nuvemshop" in baixo or "tiendanube" in baixo:
        rel.plataforma = "Nuvemshop"

    anos = [int(a) for a in _ANO_RE.findall(html)]
    if anos:
        rel.ano_copyright = max(anos)

    rel.emails = _extrair_emails(sopa, html)


def _extrair_emails(sopa: BeautifulSoup, html: str) -> list[str]:
    candidatos: list[str] = []
    for a in sopa.find_all("a", href=True):
        href = a["href"].strip()
        if href.lower().startswith("mailto:"):
            candidatos.append(href[7:].split("?")[0])
    candidatos.extend(_EMAIL_RE.findall(sopa.get_text(" ")))
    vistos: list[str] = []
    for email in candidatos:
        email = email.strip().strip(".").lower()
        if not _EMAIL_RE.fullmatch(email):
            continue
        if any(i in email for i in _EMAIL_IGNORAR):
            continue
        if email not in vistos:
            vistos.append(email)
    return vistos[:3]
