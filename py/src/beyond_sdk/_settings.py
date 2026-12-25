"""A client's settings, checked before anything is sent."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlsplit

from beyond_sdk._time import Duration
from beyond_sdk.errors import BadInputError, UnauthenticatedError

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


@dataclass(frozen=True, slots=True, kw_only=True)
class RequestInfo:
    """A request that is about to be sent, as ``on_request`` sees it. It holds no credential.

    Attributes:
        method: The HTTP method.
        url: The full address, with its query.
    """

    method: str
    url: str


@dataclass(frozen=True, slots=True, kw_only=True)
class ResponseInfo:
    """An answer that came back, as ``on_response`` sees it.

    Attributes:
        method: The HTTP method of the request.
        url: The address it was sent to.
        status: The HTTP status.
        request_id: The API's ID of the request, to quote to support.
    """

    method: str
    url: str
    status: int
    request_id: str | None


def _header_value(name: str, value: str, allowed: re.Pattern[str]) -> str:
    # The message never repeats the value.
    if allowed.fullmatch(value) is None:
        msg = f"{name} has spaces, line breaks or other characters it cannot have."
        raise BadInputError(msg)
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
        msg = "base_url is not a URL."
        raise BadInputError(msg) from None
    if not parts.scheme or not host:
        msg = "base_url is not a URL."
        raise BadInputError(msg)
    trusted = parts.scheme == "https" or (
        parts.scheme == "http" and _LOOPBACK.fullmatch(host) is not None
    )
    if not trusted:
        msg = "base_url must use https. Plain http is only for localhost."
        raise BadInputError(msg)
    if "@" in parts.netloc or "?" in url or "#" in url:
        msg = "base_url must be a scheme, a host and a path only."
        raise BadInputError(msg)
    return url.rstrip("/")


def _retries(count: object) -> int:
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        msg = f"max_retries must be a whole number from 0, not {count!r}."
        raise BadInputError(msg)
    return count


def _seconds(name: str, value: Duration) -> float:
    seconds = value.total_seconds() if isinstance(value, timedelta) else value
    if not seconds > 0:  # NaN too
        msg = f"{name} must be above 0 seconds, or math.inf, not {seconds}."
        raise BadInputError(msg)
    return seconds


@dataclass(frozen=True, slots=True)
class Settings:
    """What one client was set up with, checked."""

    api_key: Hidden
    #: Without a trailing slash.
    base_url: str
    tenant_id: str | None
    max_retries: int
    request_timeout: float


def settings(
    *,
    api_key: str | None,
    base_url: str | None,
    tenant_id: str | None,
    max_retries: int,
    request_timeout: Duration,
) -> Settings:
    """What was given, then the environment's ``BEYOND_API_KEY`` and ``BEYOND_BASE_URL``."""
    key = Hidden(os.environ.get("BEYOND_API_KEY", "") if api_key is None else api_key)
    api_key = key  # not in a traceback's locals from here on
    if not key:
        msg = "There is no API key."
        raise UnauthenticatedError(msg)
    _header_value("api_key", key, _TOKEN)
    url = os.environ.get("BEYOND_BASE_URL") if base_url is None else base_url
    return Settings(
        api_key=key,
        base_url=_base(DEFAULT_BASE_URL if url is None else url),
        tenant_id=None if tenant_id is None else _header_value("tenant_id", tenant_id, _TOKEN),
        max_retries=_retries(max_retries),
        request_timeout=_seconds("request_timeout", request_timeout),
    )
