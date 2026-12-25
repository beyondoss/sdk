"""The proxy and certificate settings of the environment, as a client takes them. No I/O."""

from __future__ import annotations

import os
from typing import Final

import httpx2

from beyond_sdk.errors import BadInputError

#: A plain ``http://`` address goes through no proxy, which would read what is sent to it, the API
#: key included. Only this machine is reached that way.
NO_PROXY_FOR_HTTP: Final[dict[str, None]] = {"http://": None}
#: What making a client raises for a setting it cannot use.
CLIENT_SETUP_ERRORS: Final = (ImportError, ValueError, OSError, httpx2.InvalidURL)

_PROXIES: Final = ("http_proxy", "https_proxy", "all_proxy")


def _usable(proxy: str) -> bool:
    try:
        url = proxy if "://" in proxy else f"http://{proxy}"
        httpx2.HTTPTransport(proxy=url, trust_env=False).close()
    except CLIENT_SETUP_ERRORS:
        return False
    return True


def client_setup_error(cause: Exception) -> BadInputError:
    """Which variable stopped a client being made.

    Its value is never shown: a proxy's can hold a password.

    Returns:
        The error to raise, which names the variable.
    """
    if isinstance(cause, OSError):
        names = [name for name in ("SSL_CERT_FILE", "SSL_CERT_DIR") if name in os.environ]
        message = "cannot be read as certificates."
    else:
        names = [
            name
            for name, value in os.environ.items()
            if name.lower() in _PROXIES and value and not _usable(value)
        ]
        names = names or [name for name in os.environ if name.lower() == "no_proxy"]
        message = "cannot be used: a proxy is an http:// or https:// URL (SOCKS needs socksio)."
    named = " and ".join(names) or "The system's proxy or certificate settings"
    error = BadInputError(f"{named} {message}")
    error.hint = "Correct it, or unset it."
    return error
