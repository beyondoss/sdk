"""The API key, added as a request leaves: no request that the SDK holds carries it."""

from __future__ import annotations

import re
from collections.abc import Generator
from typing import Final
from urllib.parse import urlsplit

import httpx2
import msgspec

from beyond_sdk._generated.platform import SandboxDetail
from beyond_sdk._models.secret import Hidden
from beyond_sdk.errors import ProtocolError


class _Bytes(bytes):
    """A header's value that a traceback's locals do not show."""

    def __repr__(self) -> str:
        return "b'[redacted]'"


class KeyAuth(httpx2.Auth):
    def __init__(self, api_key: Hidden) -> None:
        self._value = _Bytes(api_key.encode("ascii"))

    def auth_flow(
        self, request: httpx2.Request
    ) -> Generator[httpx2.Request, httpx2.Response, None]:
        request.headers = httpx2.Headers([*request.headers.raw, (b"x-api-key", self._value)])
        yield request


#: ``https://{id}-{port}.{edge domain}/``, and nothing else.
_EXEC_URL: Final = re.compile(
    r"https://([a-z0-9]+)-([1-9][0-9]{0,4})\.([a-z0-9-]+(?:\.[a-z0-9-]+)*)/"
)


def check_exec_url(
    sandbox_id: str,
    exec_url: str,
    *,
    own: str | None,
    preview_url: str | None,
    http_ports: tuple[int, ...],
) -> str:
    """Refuses an address that is not this sandbox's own, before a token is given out for it.

    The token's address has to be the one the sandbox itself reports (``own``), in the domain its
    preview URL is in.

    Returns:
        The address, unchanged.
    """
    match = _EXEC_URL.fullmatch(exec_url)
    try:
        preview = None if preview_url is None else urlsplit(preview_url).hostname
    except ValueError:
        preview = None
    if (
        match is None
        or exec_url != own
        or match[1] != sandbox_id
        or int(match[2]) > 65_535
        or int(match[2]) in http_ports
        or (preview is not None and preview[preview.find(".") + 1 :] != match[3])
    ):
        msg = (
            f"The command address for sandbox {sandbox_id} is not its own, "
            "so no token is sent there."
        )
        raise ProtocolError(msg)
    return exec_url


def redact_traffic_token(wire: SandboxDetail) -> SandboxDetail:
    """The answer with its traffic token shown as ``[redacted]`` wherever it is printed.

    That includes the locals of a traceback.

    Returns:
        A copy of the answer.
    """
    token = wire.traffic_access_token
    if token is None:
        return wire
    return msgspec.structs.replace(wire, traffic_access_token=Hidden(token))
