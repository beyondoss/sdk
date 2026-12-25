"""The I/O that differs between the two clients. ``_io_async`` is its async twin, by hand."""

from __future__ import annotations

import contextlib
import math
import sys
import threading
import time
import weakref
from collections.abc import Callable, Generator, Iterator, Sequence
from typing import Generic, ParamSpec, TypeVar

import httpx2

from . import _fork
from ._answer import MOST_BYTES
from ._environment import DIRECT, UNUSABLE, unusable
from ._guards import forget_frames

P = ParamSpec("P")
T = TypeVar("T")


class Pool:
    """The connections of one client: made on first use, closed with the client or at exit, and
    never another process's.
    """

    def __init__(self, given: httpx2.Client | None) -> None:
        self._given = given
        self._own: httpx2.Client | None = None
        #: Closes ``_own`` when the pool is collected, and at exit.
        self._closer: weakref.finalize[[], Pool] | None = None
        self._lock = _fork.Lock()
        _fork.register(self)

    def client(self) -> httpx2.Client:
        if self._given is not None:
            return self._given
        with self._lock.held:
            if self._own is None:
                try:
                    self._own = httpx2.Client(timeout=None, limits=_fork.LIMITS, mounts=DIRECT)
                except UNUSABLE as cause:
                    raise unusable(cause) from None
                self._closer = weakref.finalize(self, self._own.close)
            return self._own

    def forget(self) -> None:
        """Drops the connections without closing them: the parent still uses them."""
        if self._closer is not None:
            self._closer.detach()
        _fork.keep(self._own)
        self._own = self._closer = None

    def close(self) -> None:
        """Closes what this pool made, not a client that was given to it."""
        with self._lock.held:
            closer, self._own, self._closer = self._closer, None, None
        if closer is not None:
            closer()


def sleep(seconds: float) -> None:
    time.sleep(seconds)


def next_line(lines: Iterator[str], limit: float) -> str | None:
    """The next line, None at the end. A blocking read cannot be cut off here: the request's read
    timeout bounds it.
    """
    return next(lines, None)


def exchange(
    client: httpx2.Client, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes | None]:
    """One request and its whole answer, in ``limit`` seconds. A redirect is the answer. No bytes:
    the answer is larger than ``MOST_BYTES``, or compressed more than once.

    Ctrl-C closes the connection. A blocking call cannot be cut off without a thread for it, so
    ``limit`` bounds each connect, write and read on its own, and the whole is checked only
    between reads of the body. A body that drips ends within twice the limit. Headers that drip,
    each piece inside the limit, are bounded only by their size, not by time.
    """
    try:
        return _answered(client, request, auth, limit)
    except BaseException as error:
        # The transport's frames hold the headers and the body, the key among them.
        forget_frames(error)
        del request
        raise


def _answered(
    client: httpx2.Client, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes | None]:
    deadline = time.monotonic() + limit
    request.extensions["timeout"] = httpx2.Timeout(None if limit == math.inf else limit).as_dict()
    response = client.send(request, auth=auth, follow_redirects=False, stream=True)
    try:
        # Each layer of compression multiplies what one read can become.
        if "," in response.headers.get("content-encoding", ""):
            return response, None
        chunks: list[bytes] = []
        size = 0
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > MOST_BYTES:
                return response, None
            chunks.append(chunk)
            if time.monotonic() > deadline:
                raise TimeoutError
        return response, b"".join(chunks)
    finally:
        response.close()


def pending(work: Callable[P, T]) -> Callable[P, T]:
    """The sync client returns what ``create`` and ``fork`` made, which ``with`` takes as it is."""
    return work


class Gate:
    """A lock for one client."""

    def __init__(self) -> None:
        self._lock = _fork.Lock()

    @contextlib.contextmanager
    def __call__(self, limit: float) -> Generator[bool]:
        """Waits up to ``limit`` seconds for the lock. False: it did not get it."""
        lock = self._lock.held
        entered = False
        try:
            entered = lock.acquire(
                timeout=-1 if limit == math.inf else min(limit, threading.TIMEOUT_MAX)
            )
            yield entered
        finally:
            if entered:
                lock.release()


def together(calls: Sequence[Callable[[], T]]) -> list[T | Exception]:
    """Makes the calls, one after another. Each one's answer, or what it raised."""
    results: list[T | Exception] = []
    for call in calls:
        try:
            results.append(call())
        except Exception as error:  # noqa: BLE001
            results.append(error)
    return results


class Flight(Generic[T]):
    """A request. Ctrl-C closes its connection, so nothing is left on its way to hear out."""

    def run(self, work: Callable[[], T]) -> T:
        return work()

    def land(self, limit: float) -> tuple[T] | Exception | None:
        return None


def unstoppable(work: Callable[[], None]) -> None:
    """Runs ``work``. It bounds itself; a second Ctrl-C ends it."""
    work()


def finishing(work: Callable[[], None]) -> BaseException | None:
    """Runs ``work``, the delete at the end of a block. A Ctrl-C that lands during it runs it again,
    and is returned for the caller to raise; a second one ends it, as does the first when the block
    itself ended with Ctrl-C. ``work`` must be safe to run twice.
    """
    ending = isinstance(sys.exception(), KeyboardInterrupt)
    try:
        work()
    except KeyboardInterrupt as interrupt:
        if ending:
            raise
        work()
        return interrupt
    return None
