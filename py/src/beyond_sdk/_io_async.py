"""The I/O that differs between the two clients. ``_io_sync`` is its sync twin, by hand."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable, Coroutine, Generator, Sequence
from contextlib import AbstractAsyncContextManager
from types import TracebackType
from typing import Generic, ParamSpec, TypeVar

import httpx2

from . import _fork

P = ParamSpec("P")
T = TypeVar("T")
C = TypeVar("C", bound=AbstractAsyncContextManager[object])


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


async def next_line(lines: AsyncIterator[str], limit: float) -> str | None:
    """The next line within ``limit`` seconds, or ``TimeoutError``. None at the end."""
    async with asyncio.timeout(None if limit == float("inf") else limit):
        return await anext(lines, None)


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


class AsyncPending(Coroutine[object, None, C]):
    """What ``create`` and ``fork`` return: await it, or use it with ``async with`` as it is."""

    def __init__(self, work: Coroutine[object, None, C]) -> None:
        self._work = work
        self._made: C | None = None

    def __await__(self) -> Generator[object, None, C]:
        return self._work.__await__()

    def send(self, value: None, /) -> object:
        return self._work.send(value)

    def throw(
        self,
        typ: type[BaseException] | BaseException,
        val: object = None,
        tb: TracebackType | None = None,
        /,
    ) -> object:
        error = typ() if isinstance(typ, type) else typ
        return self._work.throw(error if tb is None else error.with_traceback(tb))

    def close(self) -> None:
        self._work.close()

    async def __aenter__(self) -> C:
        self._made = await self._work
        await self._made.__aenter__()
        return self._made

    async def __aexit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        if self._made is not None:
            await self._made.__aexit__(kind, error, traceback)


def pending(
    work: Callable[P, Coroutine[object, None, C]],
) -> Callable[P, AsyncPending[C]]:
    def call(*args: P.args, **kwargs: P.kwargs) -> AsyncPending[C]:
        return AsyncPending(work(*args, **kwargs))

    return call


class Gate:
    """A lock for one client: one for each event loop."""

    def __init__(self) -> None:
        self._lock: asyncio.Lock | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def __call__(self) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        if self._lock is None or self._loop is not loop:
            self._lock, self._loop = asyncio.Lock(), loop
        return self._lock


async def together(
    calls: Sequence[Callable[[], Coroutine[object, None, T]]],
) -> list[T | Exception]:
    """Makes the calls at once. Each one's answer, or what it raised."""

    async def one(call: Callable[[], Coroutine[object, None, T]]) -> T | Exception:
        try:
            return await call()
        except Exception as error:  # noqa: BLE001
            return error

    return list(await asyncio.gather(*(one(call) for call in calls)))


def _seen(task: asyncio.Task[T]) -> None:
    # Its error is the caller's, or nobody's once they have left.
    if not task.cancelled():
        task.exception()


class Flight(Generic[T]):
    """A request that the caller's cancel does not cut off, or what it made would have no ID."""

    def __init__(self) -> None:
        self._task: asyncio.Task[T] | None = None

    async def run(self, work: Callable[[], Coroutine[object, None, T]]) -> T:
        self._task = asyncio.ensure_future(work())
        self._task.add_done_callback(_seen)
        return await asyncio.shield(self._task)

    async def land(self, limit: float) -> tuple[T] | Exception | None:
        """After a cancel: the answer or the error of what was on its way, heard out for ``limit``
        seconds. None: nothing is known.
        """
        task = self._task
        if task is None:
            return None
        await asyncio.wait({task}, timeout=limit)
        if not task.done():
            task.cancel()
            return None
        if task.cancelled():
            return None
        error = task.exception()
        if error is None:
            return (task.result(),)
        return error if isinstance(error, Exception) else None


async def unstoppable(work: Callable[[], Coroutine[object, None, None]]) -> None:
    """Runs ``work`` to its end, even if the caller is cancelled again. It bounds itself."""
    task = asyncio.ensure_future(work())
    while not task.done():
        try:
            await asyncio.wait({task})
        except asyncio.CancelledError:
            continue
    task.result()
