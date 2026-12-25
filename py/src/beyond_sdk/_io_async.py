"""The I/O that differs between the two clients. ``_io_sync`` is its sync twin, by hand."""

from __future__ import annotations

import asyncio
import contextlib
import functools
import weakref
from collections.abc import (
    AsyncGenerator,
    Callable,
    Coroutine,
    Generator,
    Sequence,
)
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from types import TracebackType
from typing import Generic, ParamSpec, TypeVar

import httpx2

from beyond_sdk import _after_fork
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._deadline import NO_DEADLINE, Deadline
from beyond_sdk._http.answer import MAX_ANSWER_BYTES
from beyond_sdk._http.environment import CLIENT_SETUP_ERRORS, NO_PROXY_FOR_HTTP, client_setup_error

P = ParamSpec("P")
T = TypeVar("T")
C = TypeVar("C", bound=AbstractAsyncContextManager[object])


#: Work nobody waits for, held so it is not collected half done.
_behind: set[asyncio.Task[None]] = set()


def in_background(work: Callable[[], Coroutine[None, None, None]]) -> None:
    """Runs ``work`` without anyone waiting for it."""
    task = asyncio.get_running_loop().create_task(work())
    _behind.add(task)
    task.add_done_callback(_behind.discard)


class _Client(httpx2.AsyncClient):
    #: Requests of ``send_and_read`` on their way.
    busy = 0


@dataclass(frozen=True, slots=True)
class _Held:
    client: _Client
    #: Suspended until the loop shuts down; see ``Pool._until_shutdown``.
    hook: AsyncGenerator[None, None]


async def _until_shutdown(
    pool: dict[asyncio.AbstractEventLoop, _Held],
    loop: asyncio.AbstractEventLoop,
    client: _Client,
) -> AsyncGenerator[None, None]:
    """Hear, while the loop still runs, that it is ending.

    ``shutdown_asyncgens()`` closes this generator, which is the one way to hear it.
    """
    try:
        yield
    finally:
        held = pool.get(loop)
        if held is not None and held.client is client:
            # The caller's own generators close beside this one: their deletes go first.
            await asyncio.sleep(0)
            while client.busy:  # noqa: ASYNC110
                await asyncio.sleep(0.02)
            pool.pop(loop, None)
            await client.aclose()


def _close_dropped(pool: dict[asyncio.AbstractEventLoop, _Held]) -> None:
    """The pool was collected without ``close()``: each loop closes its own set."""
    for loop, held in list(pool.items()):
        # A loop closed by now can close nothing.
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(_close_on, loop, held)


def _close_on(loop: asyncio.AbstractEventLoop, held: _Held) -> None:
    loop.create_task(held.hook.aclose())


class Pool:
    """The connections of one client, a set for each event loop.

    Each set is made on first use, closed when the loop shuts down, and never used by another
    process.

    A connection belongs to the loop that made it. ``asyncio.run`` closes a loop's set as it ends.
    A loop closed by hand without ``shutdown_asyncgens()`` can no longer close its set: it is
    dropped, for the collector, when a new loop first calls or on ``aclose()``.
    """

    def __init__(self, given: httpx2.AsyncClient | None) -> None:
        self._given = given
        #: Threads with a loop each share this; every change to it is one dict operation.
        self._held: dict[asyncio.AbstractEventLoop, _Held] = {}
        # Holds the sets until the pool is collected, so that they are still whole to close.
        weakref.finalize(self, _close_dropped, self._held).atexit = False
        _after_fork.reset_in_child(self)

    def client(self) -> httpx2.AsyncClient:
        if self._given is not None:
            return self._given
        loop = asyncio.get_running_loop()
        held = self._held.get(loop)
        if held is None:
            self._drop_closed()
            try:
                client = _Client(
                    timeout=None, limits=_after_fork.POOL_LIMITS, mounts=NO_PROXY_FOR_HTTP
                )
            except CLIENT_SETUP_ERRORS as cause:
                raise client_setup_error(cause) from None
            hook = _until_shutdown(self._held, loop, client)
            # Its first step tells the loop of it, and reaches the ``yield`` without waiting.
            with contextlib.suppress(StopIteration):
                hook.__anext__().send(None)
            held = self._held[loop] = _Held(client, hook)
        return held.client

    def _drop_closed(self) -> None:
        for loop in list(self._held):
            if loop.is_closed():
                self._held.pop(loop, None)

    def reset_after_fork(self) -> None:
        """Drops the connections without closing them: the parent still uses them."""
        for held in self._held.values():
            _after_fork.never_finalize(held)
        self._held.clear()

    async def close(self) -> None:
        """Closes what this pool made on the running loop, not a client that was given to it.

        Another loop's connections are that loop's to close.
        """
        self._drop_closed()
        held = self._held.pop(asyncio.get_running_loop(), None)
        if held is not None:
            await held.client.aclose()
            await held.hook.aclose()


async def sleep(seconds: float) -> None:
    await asyncio.sleep(seconds)


class Download:
    """An answer whose body is read as it comes."""

    def __init__(self, response: httpx2.Response) -> None:
        self.status = response.status_code
        self._chunks = response.aiter_bytes()

    async def chunk(self, limit: float) -> bytes | None:
        """The next bytes within ``limit`` seconds, or ``TimeoutError``. None at the end."""
        async with asyncio.timeout(None if limit == float("inf") else limit):
            return await anext(self._chunks, None)


@contextlib.asynccontextmanager
async def download(
    client: httpx2.AsyncClient, request: httpx2.Request
) -> AsyncGenerator[Download, None]:
    """The answer to ``request``, open for the block.

    No redirect is followed, and no credential that ``client`` carries of its own is added.

    Yields:
        The answer, its body not read yet.
    """
    response = await client.send(request, auth=httpx2.Auth(), follow_redirects=False, stream=True)
    try:
        yield Download(response)
    finally:
        await response.aclose()


async def send_and_read(
    client: httpx2.AsyncClient, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes | None]:
    """One request and its whole answer, in ``limit`` seconds.

    A redirect is the answer. No bytes: the answer is larger than ``MAX_ANSWER_BYTES``, or
    compressed more than once.

    Cancelling the task closes the connection.

    Returns:
        The answer and its bytes.
    """
    # ``limit`` alone decides: a given client's own timeout would cut a request the API holds.
    request.extensions["timeout"] = httpx2.Timeout(None).as_dict()
    counted = client if isinstance(client, _Client) else None
    if counted is not None:
        counted.busy += 1
    try:
        async with asyncio.timeout(None if limit == float("inf") else limit):
            return await _answered(client, request, auth)
    except BaseException as error:
        # The transport's frames hold the headers and the body, the key among them.
        drop_tracebacks(error)
        del request
        raise
    finally:
        if counted is not None:
            counted.busy -= 1


async def _answered(
    client: httpx2.AsyncClient, request: httpx2.Request, auth: httpx2.Auth
) -> tuple[httpx2.Response, bytes | None]:
    response = await client.send(request, auth=auth, follow_redirects=False, stream=True)
    try:
        # Each layer of compression multiplies what one read can become.
        if "," in response.headers.get("content-encoding", ""):
            return response, None
        chunks: list[bytes] = []
        size = 0
        async for chunk in response.aiter_bytes():
            size += len(chunk)
            if size > MAX_ANSWER_BYTES:
                return response, None
            chunks.append(chunk)
        return response, b"".join(chunks)
    finally:
        await response.aclose()


class AsyncPending(Coroutine[object, None, C]):
    """What ``create`` and ``fork`` return: something to await, or to use with ``async with``.

    Args:
        work: The call that is to run.
    """

    def __init__(self, work: Coroutine[object, None, C]) -> None:
        self._work = work
        self._made: C | None = None

    def __await__(self) -> Generator[object, None, C]:
        return self._work.__await__()

    def send(self, value: None, /) -> object:
        """Run the call a step on, as part of the coroutine protocol.

        Args:
            value: ``None``.

        Returns:
            What the call yields to the event loop.
        """
        return self._work.send(value)

    def throw(
        self,
        typ: type[BaseException] | BaseException,
        val: object = None,
        tb: TracebackType | None = None,
        /,
    ) -> object:
        """Raise inside the call, as part of the coroutine protocol.

        Args:
            typ: The exception, or its class.
            val: Not used.
            tb: The traceback to raise it with. Left out, its own.

        Returns:
            What the call yields to the event loop.
        """
        del val  # The protocol passes it. An exception carries its own.
        error = typ() if isinstance(typ, type) else typ
        return self._work.throw(error if tb is None else error.with_traceback(tb))

    def close(self) -> None:
        """Give up the call without running it further."""
        self._work.close()

    async def __aenter__(self) -> C:
        self._made = await self._work
        await self._made.__aenter__()
        return self._made

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        if self._made is not None:
            await self._made.__aexit__(exc_type, error, traceback)


def pending(
    work: Callable[P, Coroutine[object, None, C]],
) -> Callable[P, AsyncPending[C]]:
    @functools.wraps(work)  # so that ``help`` and an editor see its signature and docstring
    def call(*args: P.args, **kwargs: P.kwargs) -> AsyncPending[C]:
        return AsyncPending(work(*args, **kwargs))

    return call


class LoopLock:
    """A lock for one client: one for each event loop."""

    def __init__(self) -> None:
        self._locks: dict[asyncio.AbstractEventLoop, asyncio.Lock] = {}
        _after_fork.reset_in_child(self)

    def reset_after_fork(self) -> None:
        """A lock held at a fork stays held in the child."""
        self._locks = {}

    @contextlib.asynccontextmanager
    async def __call__(self, limit: float) -> AsyncGenerator[bool, None]:
        """Waits up to ``limit`` seconds for the lock. False: it did not get it."""
        loop = asyncio.get_running_loop()
        lock = self._locks.get(loop)
        if lock is None:
            for other in list(self._locks):
                if other.is_closed():
                    self._locks.pop(other, None)
            lock = self._locks[loop] = asyncio.Lock()
        entered = False
        try:
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(None if limit == float("inf") else limit):
                    entered = await lock.acquire()
            yield entered
        finally:
            if entered:
                lock.release()


async def gather_results(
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


class SharedCall(Generic[T]):
    """One lookup for all who wait for it. One that is cancelled leaves it running."""

    def __init__(self) -> None:
        self._task: asyncio.Task[T] | None = None

    async def run(
        self, work: Callable[[Deadline], Coroutine[object, None, T]], deadline: Deadline
    ) -> T:
        task = self._task
        if task is None or task.done() or task.get_loop() is not asyncio.get_running_loop():
            task = self._task = asyncio.ensure_future(work(NO_DEADLINE))
            task.add_done_callback(_seen)
        limit = deadline.left
        async with asyncio.timeout(None if limit == float("inf") else limit):
            return await asyncio.shield(task)


class ShieldedRequest(Generic[T]):
    """A request that the caller's cancel does not cut off, or what it made would have no ID."""

    def __init__(self) -> None:
        self._task: asyncio.Task[T] | None = None

    async def run(self, work: Callable[[], Coroutine[object, None, T]]) -> T:
        self._task = asyncio.ensure_future(work())
        self._task.add_done_callback(_seen)
        return await asyncio.shield(self._task)

    async def outcome_after_cancel(self, limit: float) -> tuple[T] | Exception | None:
        """After a cancel, the answer or the error of what was on its way.

        It is heard out for ``limit`` seconds. ``None`` means that nothing is known.

        Returns:
            The answer in a tuple of one, the error, or ``None``.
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


async def run_shielded(
    work: Callable[[], Coroutine[object, None, None]],
) -> BaseException | None:
    """Runs ``work`` to its end, even if the caller is cancelled.

    It bounds itself. Returns the cancel it held off, for the caller to raise.

    Returns:
        The cancel it held off, or ``None``.
    """
    task = asyncio.ensure_future(work())
    held: BaseException | None = None
    while not task.done():
        try:
            await asyncio.wait({task})
        except asyncio.CancelledError as cancel:
            held = cancel
    task.result()
    return held


#: For the delete at the end of a block: a cancel that lands during it does not cut it off.
run_block_exit = run_shielded


async def run_blocking(work: Callable[[], T]) -> T:
    """``work()`` in a thread.

    A cancel waits for it to end before it is raised, so that nothing still uses what the caller is
    about to remove.

    Returns:
        What ``work`` returns.
    """
    running = asyncio.ensure_future(asyncio.to_thread(work))
    try:
        return await asyncio.shield(running)
    except asyncio.CancelledError:
        while not running.done():
            with contextlib.suppress(asyncio.CancelledError):
                await asyncio.wait([running])
        if not running.cancelled():
            running.exception()
        raise
