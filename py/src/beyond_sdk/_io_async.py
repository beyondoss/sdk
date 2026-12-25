"""The I/O that differs between the two clients. ``_io_sync`` is its sync twin, by hand."""

from __future__ import annotations

import asyncio

import httpx2

from . import _fork


class Pool:
    """The connections of one client: made on first use, and never another process's."""

    def __init__(self, given: httpx2.AsyncClient | None) -> None:
        self._given = given
        self._own: httpx2.AsyncClient | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        _fork.register(self)

    def client(self) -> httpx2.AsyncClient:
        if self._given is not None:
            return self._given
        loop = asyncio.get_running_loop()
        # A connection belongs to the event loop that made it: ``asyncio.run`` twice is two.
        if self._own is None or self._loop is not loop:
            self._own = httpx2.AsyncClient(timeout=None, limits=_fork.LIMITS)
            self._loop = loop
        return self._own

    def forget(self) -> None:
        """Drops the connections without closing them: the parent still uses them."""
        _fork.keep(self._own)
        self._own = None

    async def close(self) -> None:
        """Closes what this pool made, not a client that was given to it."""
        own, self._own = self._own, None
        if own is not None and self._loop is asyncio.get_running_loop():
            await own.aclose()


async def sleep(seconds: float) -> None:
    await asyncio.sleep(seconds)


async def exchange(
    client: httpx2.AsyncClient, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes]:
    """One request and its whole answer, in ``limit`` seconds. A redirect is the answer.

    Cancelling the task closes the connection.
    """
    # ``limit`` alone decides: a given client's own timeout would cut a request the API holds.
    request.extensions["timeout"] = httpx2.Timeout(None).as_dict()
    async with asyncio.timeout(None if limit == float("inf") else limit):
        response = await client.send(request, auth=auth, follow_redirects=False)
        return response, response.content
