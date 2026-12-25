"""The I/O that differs between the two clients. ``_io_async`` is its async twin, by hand."""

from __future__ import annotations

import math
import time

import httpx2

from . import _fork


class Pool:
    """The connections of one client: made on first use, and never another process's."""

    def __init__(self, given: httpx2.Client | None) -> None:
        self._given = given
        self._own: httpx2.Client | None = None
        _fork.register(self)

    def client(self) -> httpx2.Client:
        if self._given is not None:
            return self._given
        if self._own is None:
            self._own = httpx2.Client(timeout=None, limits=_fork.LIMITS)
        return self._own

    def forget(self) -> None:
        """Drops the connections without closing them: the parent still uses them."""
        _fork.keep(self._own)
        self._own = None

    def close(self) -> None:
        """Closes what this pool made, not a client that was given to it."""
        own, self._own = self._own, None
        if own is not None:
            own.close()


def sleep(seconds: float) -> None:
    time.sleep(seconds)


def exchange(
    client: httpx2.Client, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes]:
    """One request and its whole answer, in ``limit`` seconds. A redirect is the answer.

    Ctrl-C closes the connection. A blocking read cannot be interrupted, so the limit bounds
    each wait and is checked between reads: a server that drips may take up to twice as long.
    """
    deadline = time.monotonic() + limit
    request.extensions["timeout"] = httpx2.Timeout(None if limit == math.inf else limit).as_dict()
    response = client.send(request, auth=auth, follow_redirects=False, stream=True)
    try:
        chunks: list[bytes] = []
        for chunk in response.iter_bytes():
            chunks.append(chunk)
            if time.monotonic() > deadline:
                raise TimeoutError
        return response, b"".join(chunks)
    finally:
        response.close()
