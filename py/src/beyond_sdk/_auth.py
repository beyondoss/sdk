"""The API key, added as a request leaves: no request that the SDK holds carries it."""

from __future__ import annotations

from collections.abc import Generator

import httpx2

from beyond_sdk._settings import Hidden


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
