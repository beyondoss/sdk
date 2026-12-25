"""The I/O that differs between the two clients. ``_io_async`` is its async twin, by hand."""

from __future__ import annotations

import contextlib
import math
import socket
import sys
import threading
import time
import weakref
from collections.abc import Callable, Generator, Sequence
from types import TracebackType
from typing import Generic, ParamSpec, Protocol, TypeVar, runtime_checkable

import httpx2

from beyond_sdk import _after_fork
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._deadline import Deadline
from beyond_sdk._http.answer import MAX_ANSWER_BYTES
from beyond_sdk._http.environment import CLIENT_SETUP_ERRORS, NO_PROXY_FOR_HTTP, client_setup_error

P = ParamSpec("P")
T = TypeVar("T")


def in_background(work: Callable[[], None]) -> None:
    """Runs ``work`` without anyone waiting for it, on a thread that does not hold the exit."""
    threading.Thread(target=work, daemon=True).start()


class _Call:
    """One entry into the HTTP library, marked until it ends cleanly.

    Ctrl-C can land between one of the library's locks being taken and the block that releases it,
    so a mark that stays says that its client may be locked for good. An ``Exception`` is a clean
    end.
    """

    __slots__ = ("_handled", "_marks")

    def __init__(self, marks: dict[_Call, int]) -> None:
        self._marks = marks
        self._handled: BaseException | None = None

    def __enter__(self) -> None:
        self._handled = sys.exception()
        self._marks[self] = threading.get_ident()

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        if error is not None:
            if not isinstance(error, Exception):
                return
            # An interrupt that the library's cleanup turned into an error of its own is still one.
            cause = error.__context__
            while cause is not None and cause is not self._handled:
                if not isinstance(cause, Exception):
                    raise cause
                cause = cause.__context__
        self._marks.pop(self, None)


class _Client(httpx2.Client):
    """A client the SDK made, and the calls now inside it."""

    def __init__(self) -> None:
        super().__init__(timeout=None, limits=_after_fork.POOL_LIMITS, mounts=NO_PROXY_FOR_HTTP)
        #: The thread of each call that has not ended cleanly.
        self.marks: dict[_Call, int] = {}

    def torn(self) -> bool:
        """A call of this thread was interrupted inside the library."""
        return threading.get_ident() in list(self.marks.values())


def _entry(client: httpx2.Client) -> contextlib.AbstractContextManager[None]:
    """What each call into the library is made under. A given client is not watched."""
    return _Call(client.marks) if isinstance(client, _Client) else contextlib.nullcontext()


@runtime_checkable
class _Network(Protocol):
    def get_extra_info(self, info: str) -> object: ...


def _close(client: httpx2.Client, response: httpx2.Response) -> None:
    """Lets go of a response.

    After an interrupt inside the SDK's own client, without the library, which could block on a lock
    left taken: the socket is closed under it.
    """
    if not (isinstance(client, _Client) and client.torn()):
        with _entry(client):
            response.close()
        return
    network: object = response.extensions.get("network_stream")
    sock = network.get_extra_info("socket") if isinstance(network, _Network) else None
    if isinstance(sock, socket.socket):
        # The other side may have closed it already.
        with contextlib.suppress(OSError):
            sock.shutdown(socket.SHUT_RDWR)
        sock.close()


def _close_all(clients: dict[bool, _Client]) -> None:
    """Closes each, but one that a call is inside or was interrupted in: closing it could block."""
    for main in list(clients):
        client = clients.pop(main, None)
        if client is not None and not client.marks:
            client.close()


class Pool:
    """The connections of one client.

    They are made on first use, closed with the client or at exit, and never used by another
    process.

    Ctrl-C raises in the main thread only, and may leave a lock of the HTTP library taken. So the
    main thread has a client of its own, all other threads share one, and one that a call was
    interrupted in is dropped for a new one. A given client is used as it is.
    """

    def __init__(self, given: httpx2.Client | None) -> None:
        self._given = given
        #: By "is the main thread's". Every change to it is one dict operation.
        self._own: dict[bool, _Client] = {}
        # Holds them until the pool is collected, so that they are still whole to close.
        weakref.finalize(self, _close_all, self._own)
        _after_fork.reset_in_child(self)

    def client(self) -> httpx2.Client:
        if self._given is not None:
            return self._given
        main = threading.get_ident() == threading.main_thread().ident
        client = self._own.get(main)
        if client is not None and client.torn():
            self._own.pop(main, None)
            client = None
        if client is None:
            try:
                made = _Client()
            except CLIENT_SETUP_ERRORS as cause:
                raise client_setup_error(cause) from None
            # Of two threads that make one at once, both get the same.
            client = self._own.setdefault(main, made)
        return client

    def reset_after_fork(self) -> None:
        """Drops the connections without closing them: the parent still uses them."""
        for client in self._own.values():
            _after_fork.never_finalize(client)
        self._own.clear()

    def close(self) -> None:
        """Closes what this pool made, not a client that was given to it."""
        _close_all(self._own)


class Download:
    """An answer whose body is read as it comes."""

    def __init__(self, client: httpx2.Client, response: httpx2.Response) -> None:
        self.status = response.status_code
        self._entry = _entry(client)
        self._chunks = response.iter_bytes()

    def chunk(self, _: float) -> bytes | None:
        """The next bytes, None at the end.

        A blocking read cannot be cut off here: the request's read timeout bounds it.

        Returns:
            The bytes, or ``None``.
        """
        with self._entry:
            return next(self._chunks, None)


@contextlib.contextmanager
def download(client: httpx2.Client, request: httpx2.Request) -> Generator[Download]:
    """The answer to ``request``, open for the block.

    No redirect is followed, and no credential that ``client`` carries of its own is added.

    Yields:
        The answer, its body not read yet.
    """
    with _entry(client):
        response = client.send(request, auth=httpx2.Auth(), follow_redirects=False, stream=True)
    try:
        yield Download(client, response)
    finally:
        _close(client, response)


def sleep(seconds: float) -> None:
    time.sleep(seconds)


#: The longest a socket can be told to wait, in seconds: it counts milliseconds in 32 bits.
_LONGEST_SOCKET_WAIT = (2**31 - 1) // 1000


def send_and_read(
    client: httpx2.Client, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes | None]:
    """One request and its whole answer, in ``limit`` seconds.

    A redirect is the answer. No bytes: the answer is larger than ``MAX_ANSWER_BYTES``, or
    compressed more than once.

    Ctrl-C closes the connection, and the SDK's own client is not used again. A blocking call cannot
    be cut off without a thread for it, so ``limit`` bounds each connect, write and read on its own,
    and the whole is checked only between reads of the body. A body that drips ends within twice the
    limit. Headers that drip, each piece inside the limit, are bounded only by their size, not by
    time.

    Returns:
        The answer and its bytes.
    """
    try:
        return _answered(client, request, auth, limit)
    except BaseException as error:
        # The transport's frames hold the headers and the body, the key among them.
        drop_tracebacks(error)
        del request
        raise


def _answered(
    client: httpx2.Client, request: httpx2.Request, auth: httpx2.Auth, limit: float
) -> tuple[httpx2.Response, bytes | None]:
    deadline = time.monotonic() + limit
    wait = None if limit == math.inf else min(limit, _LONGEST_SOCKET_WAIT)
    request.extensions["timeout"] = httpx2.Timeout(wait).as_dict()
    entry = _entry(client)
    with entry:
        response = client.send(request, auth=auth, follow_redirects=False, stream=True)
    try:
        # Each layer of compression multiplies what one read can become.
        if "," in response.headers.get("content-encoding", ""):
            return response, None
        chunks: list[bytes] = []
        size = 0
        body = response.iter_bytes()
        while True:
            with entry:
                chunk = next(body, None)
            if chunk is None:
                return response, b"".join(chunks)
            size += len(chunk)
            if size > MAX_ANSWER_BYTES:
                return response, None
            chunks.append(chunk)
            if time.monotonic() > deadline:
                raise TimeoutError
    finally:
        _close(client, response)


def pending(work: Callable[P, T]) -> Callable[P, T]:
    """The sync client returns what ``create`` and ``fork`` made, which ``with`` takes as it is."""
    return work


class LoopLock:
    """A lock for one client."""

    def __init__(self) -> None:
        self._lock = _after_fork.Lock()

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
        except BaseException as error:
            if not isinstance(error, Exception):
                # Ctrl-C may have landed before ``entered`` was stored: this lock is given up.
                self._lock.reset_after_fork()
            raise
        finally:
            if entered:
                lock.release()


def gather_results(calls: Sequence[Callable[[], T]]) -> list[T | Exception]:
    """Makes the calls, one after another. Each one's answer, or what it raised."""
    results: list[T | Exception] = []
    for call in calls:
        try:
            results.append(call())
        except Exception as error:  # noqa: BLE001
            results.append(error)
    return results


class SharedCall(Generic[T]):
    """A lookup that the caller makes itself.

    ``_io_async`` shares one among those who wait: a blocking call cannot be cancelled.
    """

    def run(self, work: Callable[[Deadline], T], deadline: Deadline) -> T:
        return work(deadline)


class ShieldedRequest(Generic[T]):
    """A request. Ctrl-C closes its connection, so nothing is left on its way to hear out."""

    def run(self, work: Callable[[], T]) -> T:
        return work()

    def outcome_after_cancel(self, _: float) -> tuple[T] | Exception | None:
        return None


def run_shielded(work: Callable[[], None]) -> None:
    """Runs ``work``. It bounds itself; a second Ctrl-C ends it."""
    work()


def run_block_exit(work: Callable[[], None]) -> BaseException | None:
    """Runs ``work``, the delete at the end of a block.

    A Ctrl-C that lands during it runs it again, and is returned for the caller to raise; a second
    one ends it, as does the first when the block itself ended with Ctrl-C. ``work`` must be safe to
    run twice.

    Returns:
        The interrupt it held off, or ``None``.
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


def run_blocking(work: Callable[[], T]) -> T:
    """``work()``: a blocking caller has nothing else to keep going.

    Returns:
        What ``work`` returns.
    """
    return work()
