"""Leitura e validação do config.toml e do arquivo .env."""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

PESOS_PADRAO: dict[str, int] = {
    "sem_site": 40,
    "site_fora_do_ar": 35,
    "sem_https": 10,
    "nao_mobile": 15,
    "lento": 10,
    "sem_pixel": 10,
    "sem_analytics": 5,
    "sem_whatsapp_site": 10,
    "poucas_avaliacoes": 10,
    "nota_google_baixa": 5,
}

CANAIS = ("whatsapp", "email")
ESFORCOS = ("low", "medium", "high")


class ConfigError(Exception):
    """Erro de configuração, com mensagem pronta para o usuário."""


@dataclass
class Agencia:
    nome: str
    remetente: str
    servico: str
    oferta: str
    diferenciais: list[str] = field(default_factory=list)
    link_agenda: str = ""
    optout: str = ""


@dataclass
class Busca:
    nicho: str
    cidade: str
    limite: int = 40
    avaliacoes_minimas: int = 0
    nota_minima: int = 0


@dataclass
class Canal:
    principal: str = "whatsapp"
    tom: str = "direto e profissional"
    max_caracteres_whatsapp: int = 450


@dataclass
class IA:
    usar_ia: bool = True
    modelo: str = "claude-opus-5-5"
    esforco: str = "medium"
    paralelo: int = 4


@dataclass
class Config:
    agencia: Agencia
    busca: Busca
    canal: Canal
    ia: IA
    pesos: dict[str, int]


def _secao(dados: dict, nome: str) -> dict:
    valor = dados.get(nome, {})
    if not isinstance(valor, dict):
        raise ConfigError(f"[{nome}] precisa ser uma seção do config.toml.")
    return valor


def _texto(secao: dict, nome_secao: str, chave: str, obrigatorio: bool = True, padrao: str = "") -> str:
    valor = secao.get(chave, padrao)
    if not isinstance(valor, str):
        raise ConfigError(f'[{nome_secao}] {chave} precisa ser um texto entre aspas.')
    valor = valor.strip()
    if obrigatorio and not valor:
        raise ConfigError(f"[{nome_secao}] {chave} está vazio. Preencha no config.toml.")
    return valor


def _inteiro(secao: dict, nome_secao: str, chave: str, padrao: int, minimo: int, maximo: int) -> int:
    valor = secao.get(chave, padrao)
    # bool é subclasse de int em Python; não aceitamos true/false aqui
    if isinstance(valor, bool) or not isinstance(valor, int):
        raise ConfigError(f"[{nome_secao}] {chave} precisa ser um número inteiro (sem aspas).")
    if not minimo <= valor <= maximo:
        raise ConfigError(f"[{nome_secao}] {chave} precisa estar entre {minimo} e {maximo} (está {valor}).")
    return valor


def _booleano(secao: dict, nome_secao: str, chave: str, padrao: bool) -> bool:
    valor = secao.get(chave, padrao)
    if not isinstance(valor, bool):
        raise ConfigError(f"[{nome_secao}] {chave} precisa ser true ou false (sem aspas).")
    return valor


def load_config(caminho: str | Path | None = None) -> Config:
    caminho = Path(caminho) if caminho else BASE_DIR / "config.toml"
    if not caminho.exists():
        raise ConfigError(f"Arquivo de configuração não encontrado: {caminho}")
    try:
        with open(caminho, "rb") as f:
            dados = tomllib.load(f)
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"O config.toml tem um erro de digitação: {e}") from e

    a = _secao(dados, "agencia")
    diferenciais = a.get("diferenciais", [])
    if not isinstance(diferenciais, list) or not all(isinstance(d, str) for d in diferenciais):
        raise ConfigError('[agencia] diferenciais precisa ser uma lista de textos, ex.: ["item 1", "item 2"]')
    agencia = Agencia(
        nome=_texto(a, "agencia", "nome"),
        remetente=_texto(a, "agencia", "remetente"),
        servico=_texto(a, "agencia", "servico"),
        oferta=_texto(a, "agencia", "oferta"),
        diferenciais=[d.strip() for d in diferenciais if d.strip()],
        link_agenda=_texto(a, "agencia", "link_agenda", obrigatorio=False),
        optout=_texto(a, "agencia", "optout", obrigatorio=False),
    )
    if agencia.link_agenda and not agencia.link_agenda.startswith(("http://", "https://")):
        raise ConfigError("[agencia] link_agenda precisa começar com https://")

    b = _secao(dados, "busca")
    busca = Busca(
        nicho=_texto(b, "busca", "nicho", obrigatorio=False),
        cidade=_texto(b, "busca", "cidade", obrigatorio=False),
        limite=_inteiro(b, "busca", "limite", 40, 1, 60),
        avaliacoes_minimas=_inteiro(b, "busca", "avaliacoes_minimas", 0, 0, 100000),
        nota_minima=_inteiro(b, "busca", "nota_minima", 0, 0, 100),
    )

    c = _secao(dados, "canal")
    canal = Canal(
        principal=_texto(c, "canal", "principal", padrao="whatsapp").lower(),
        tom=_texto(c, "canal", "tom", padrao="direto e profissional"),
        max_caracteres_whatsapp=_inteiro(c, "canal", "max_caracteres_whatsapp", 450, 150, 1500),
    )
    if canal.principal not in CANAIS:
        raise ConfigError('[canal] principal precisa ser "whatsapp" ou "email".')

    i = _secao(dados, "ia")
    ia = IA(
        usar_ia=_booleano(i, "ia", "usar_ia", True),
        modelo=_texto(i, "ia", "modelo", padrao="claude-opus-5-5"),
        esforco=_texto(i, "ia", "esforco", padrao="medium").lower(),
        paralelo=_inteiro(i, "ia", "paralelo", 4, 1, 16),
    )
    if ia.esforco not in ESFORCOS:
        raise ConfigError('[ia] esforco precisa ser "low", "medium" ou "high".')

    p = _secao(dados, "pesos")
    pesos = dict(PESOS_PADRAO)
    for chave, valor in p.items():
        if chave not in PESOS_PADRAO:
            raise ConfigError(
                f"[pesos] {chave} não existe. Opções: {', '.join(PESOS_PADRAO)}"
            )
        pesos[chave] = _inteiro(p, "pesos", chave, PESOS_PADRAO[chave], 0, 100)

    return Config(agencia=agencia, busca=busca, canal=canal, ia=ia, pesos=pesos)


def load_env(caminho: str | Path | None = None) -> None:
    """Carrega KEY=VALOR de um arquivo .env sem sobrescrever variáveis já definidas."""
    caminho = Path(caminho) if caminho else BASE_DIR / ".env"
    if not caminho.exists():
        return
    for linha in caminho.read_text(encoding="utf-8-sig").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        chave, valor = linha.split("=", 1)
        chave = chave.strip()
        if chave.startswith("export "):
            chave = chave[len("export "):].strip()
        valor = valor.strip()
        if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in "\"'":
            valor = valor[1:-1]
        if chave and valor and not os.environ.get(chave):
            os.environ[chave] = valor
