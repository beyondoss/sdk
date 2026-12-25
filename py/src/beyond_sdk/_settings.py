"""A client's settings, checked before anything is sent."""

from __future__ import annotations

import math
import os
import re
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlsplit

from ._time import Duration
from .errors import BadInputError, UnauthenticatedError

DEFAULT_BASE_URL = "https://api.beyond.dev"
_TOKEN = re.compile(r"[\x21-\x7e]+")
#: A call's own header: spaces may stand inside a value, not around it.
_SPACED = re.compile(r"[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?")
_LOOPBACK = re.compile(r"localhost|::1|127(\.\d{1,3}){3}")
#: The argument that becomes this header, for what an error says.
_OPTION_OF = {"idempotency-key": "idempotency_key", "x-tenant-id": "tenant_id"}


class Hidden(str):
    """A credential as a local variable: a traceback that shows locals shows nothing."""

    __slots__ = ()

    def __repr__(self) -> str:
        return "'[redacted]'"


@dataclass(frozen=True, slots=True)
class RequestInfo:
    """What ``on_request`` sees. No credential is in it."""

    method: str
    url: str


@dataclass(frozen=True, slots=True)
class ResponseInfo:
    """What ``on_response`` sees."""

    method: str
    url: str
    status: int
    #: Quote it to support.
    request_id: str | None


def _header_value(name: str, value: str, allowed: re.Pattern[str]) -> str:
    # The message never repeats the value.
    if allowed.fullmatch(value) is None:
        raise BadInputError(f"{name} has spaces, line breaks or other characters it cannot have.")
    return value


def call_headers(own: tuple[tuple[str, str], ...]) -> dict[str, str]:
    return {
        name.lower(): _header_value(_OPTION_OF.get(name.lower(), name), value, _SPACED)
        for name, value in own
    }


def _base(url: str) -> str:
    try:
        parts = urlsplit(url)
        host, _ = parts.hostname, parts.port
    except ValueError:
        raise BadInputError("base_url is not a URL.") from None
    if not parts.scheme or not host:
        raise BadInputError("base_url is not a URL.")
    trusted = parts.scheme == "https" or (
        parts.scheme == "http" and _LOOPBACK.fullmatch(host) is not None
    )
    if not trusted:
        raise BadInputError("base_url must use https. Plain http is only for localhost.")
    if "@" in parts.netloc or "?" in url or "#" in url:
        raise BadInputError("base_url must be a scheme, a host and a path only.")
    return url.rstrip("/")


def _retries(count: object) -> float:
    """``None`` is no limit, which the retry loop counts as infinity."""
    if count is None:
        return math.inf
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise BadInputError(
            f"max_retries must be a whole number from 0, or None for no limit, not {count!r}."
        )
    return count


def _seconds(name: str, value: Duration) -> float:
    seconds = value.total_seconds() if isinstance(value, timedelta) else value
    if not seconds > 0:  # NaN too
        raise BadInputError(f"{name} must be seconds above 0, or inf, not {seconds}.")
    return seconds


@dataclass(frozen=True, slots=True)
class Settings:
    api_key: Hidden
    #: Without a trailing slash.
    base_url: str
    tenant_id: str | None
    max_retries: float
    request_timeout: float


def settings(
    *,
    api_key: str | None,
    base_url: str | None,
    tenant_id: str | None,
    max_retries: int | None,
    request_timeout: Duration,
) -> Settings:
    """What was given, then the environment's ``BEYOND_API_KEY`` and ``BEYOND_BASE_URL``."""
    key = Hidden(os.environ.get("BEYOND_API_KEY", "") if api_key is None else api_key)
    api_key = key  # not in a traceback's locals from here on
    if not key:
        raise UnauthenticatedError("There is no API key.")
    _header_value("api_key", key, _TOKEN)
    url = os.environ.get("BEYOND_BASE_URL") if base_url is None else base_url
    return Settings(
        api_key=key,
        base_url=_base(DEFAULT_BASE_URL if url is None else url),
        tenant_id=None if tenant_id is None else _header_value("tenant_id", tenant_id, _TOKEN),
        max_retries=_retries(max_retries),
        request_timeout=_seconds("request_timeout", request_timeout),
    )
