"""Every request goes to the kit, which lets a test see and change it.

A client the tests made with a ``fetch`` sends each request to it: the kit counts what was made and
cleans it up, and a test can cut, hold or change an answer. When the ``fetch`` only watches, the
request is sent from here, by ``httpx2``'s own transport.

The SDK's requests to the API go through its ``http_client``. Those to a sandbox are made by
``beyond-execd``, which takes no client, so ``intercept`` catches them where ``httpx2`` sends them.
"""

import asyncio
import base64
import os
import threading
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine, Iterator
from functools import partial

import httpx2
from pipe import Answer, Chunk, Head, Pipe, PullBody, Reply
from values import ORIGIN

#: Stands for the API key in a message: the key itself is never written.
KEY = "$BEYOND_API_KEY"
#: The kit's ``fetch`` sends these itself, or has already undone them.
_HOP = frozenset({"host", "connection", "content-length", "transfer-encoding", "accept-encoding"})
_UNDONE = frozenset({"content-encoding", "content-length", "transfer-encoding"})

Send = Callable[[httpx2.Request], Awaitable[httpx2.Response]]
BlockingSend = Callable[[httpx2.Request], httpx2.Response]


def _limit(request: httpx2.Request) -> float | None:
    limit: float | None = request.extensions.get("timeout", {}).get("read")
    return limit


def _asked(client: str, q: int, request: httpx2.Request, body: bytes | None) -> dict[str, object]:
    key = os.environ.get("BEYOND_API_KEY", "")
    headers = [
        (name, value.replace(key, KEY) if key else value)
        for name, value in request.headers.multi_items()
        if name.lower() not in _HOP
    ]
    return {
        "t": "ask",
        "q": q,
        "client": client,
        "method": request.method,
        "url": str(request.url),
        "headers": headers,
        "body": base64.b64encode(body or b"").decode(),
        "streamed": body is None,
    }


def _head(q: int, response: httpx2.Response) -> dict[str, object]:
    return {
        "t": "native",
        "q": q,
        "status": response.status_code,
        "headers": [(n, v) for n, v in response.headers.multi_items() if n.lower() not in _UNDONE],
    }


def _data(q: int, data: bytes | None) -> dict[str, object]:
    if data is None:
        return {"t": "native", "q": q, "end": True}
    return {"t": "native", "q": q, "data": base64.b64encode(data).decode()}


def _lost(q: int, error: Exception) -> dict[str, object]:
    return {"t": "native", "q": q, "failed": type(error).__name__}


class _AsyncNative:
    def __init__(self, pipe: Pipe, q: int, response: httpx2.Response) -> None:
        self._pipe = pipe
        self._q = q
        self._response = response
        self._chunks = response.aiter_bytes()
        self._tasks: set[asyncio.Task[None]] = set()
        self.error: Exception | None = None

    def pull(self) -> None:
        self._spawn(self._read())

    def close(self) -> None:
        for task in self._tasks:
            task.cancel()
        self._spawn(self._response.aclose())

    def _spawn(self, work: Coroutine[object, object, None]) -> None:
        task = self._pipe.loop.create_task(work)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _read(self) -> None:
        try:
            data = await anext(self._chunks, None)
        except Exception as error:  # noqa: BLE001  raised again if the SDK is given it
            self.error = error
            self._pipe.send(_lost(self._q, error))
        else:
            self._pipe.send(_data(self._q, data))


class _BlockingNative:
    def __init__(self, pipe: Pipe, q: int, response: httpx2.Response) -> None:
        self._pipe = pipe
        self._q = q
        self._response = response
        self._chunks = response.iter_bytes()
        self._lock = threading.Lock()
        self._reading = False
        self._closed = False
        self.error: Exception | None = None

    def pull(self) -> None:
        with self._lock:
            self._reading = True
        threading.Thread(target=self._read, daemon=True).start()

    def close(self) -> None:
        with self._lock:
            self._closed = True
            if self._reading:
                return  # the thread that reads closes it
        self._response.close()

    def _read(self) -> None:
        try:
            data = next(self._chunks, None)
        except Exception as error:  # noqa: BLE001  raised again if the SDK is given it
            self.error = error
            self._pipe.send(_lost(self._q, error))
        else:
            self._pipe.send(_data(self._q, data))
        with self._lock:
            self._reading = False
            closed = self._closed
        if closed:
            self._response.close()


def _failure(
    failed: str, message: str, request: httpx2.Request, native: Exception | None = None
) -> Exception:
    if native is not None:
        return native
    kind = httpx2.ConnectError if failed == "connect" else httpx2.ReadError
    return kind(message, request=request)


def _headers(head: Head) -> list[tuple[str, str]]:
    return [(n, v) for n, v in head.headers if n.lower() not in _UNDONE]


class _AsyncBody(httpx2.AsyncByteStream):
    def __init__(self, pipe: Pipe, q: int, request: httpx2.Request) -> None:
        self._pipe = pipe
        self._q = q
        self._request = request

    async def __aiter__(self) -> AsyncIterator[bytes]:
        while True:
            pull: dict[str, object] = {"t": "pull", "q": self._q}
            chunk = await self._pipe.ask(self._q, pull, _limit(self._request))
            assert isinstance(chunk, Chunk)
            if chunk.failed is not None:
                native = self._pipe.natives.get(self._q)
                error = native.error if isinstance(native, _AsyncNative) else None
                raise _failure(chunk.failed, chunk.message, self._request, error)
            if chunk.end:
                return
            yield base64.b64decode(chunk.data)

    async def aclose(self) -> None:
        self._pipe.drop(self._q)


class _BlockingBody(httpx2.SyncByteStream):
    def __init__(self, pipe: Pipe, q: int, request: httpx2.Request) -> None:
        self._pipe = pipe
        self._q = q
        self._request = request

    def __iter__(self) -> Iterator[bytes]:
        while True:
            pull: dict[str, object] = {"t": "pull", "q": self._q}
            chunk = self._pipe.ask_blocking(self._q, pull, _limit(self._request))
            assert isinstance(chunk, Chunk)
            if chunk.failed is not None:
                native = self._pipe.natives.get(self._q)
                error = native.error if isinstance(native, _BlockingNative) else None
                raise _failure(chunk.failed, chunk.message, self._request, error)
            if chunk.end:
                return
            yield base64.b64decode(chunk.data)

    def close(self) -> None:
        self._pipe.loop.call_soon_threadsafe(self._pipe.drop, self._q)


def _streamed(request: httpx2.Request) -> bool:
    return not isinstance(request.stream, httpx2.ByteStream)


def _piece(q: int, data: bytes | None) -> dict[str, object]:
    if data is None:
        return {"t": "body", "q": q, "end": True}
    return {"t": "body", "q": q, "data": base64.b64encode(data).decode()}


class _AsyncUpload:
    """The streamed body of a request, read as the kit asks, by the task that makes the request."""

    def __init__(self, pipe: Pipe, q: int, request: httpx2.Request) -> None:
        assert isinstance(request.stream, httpx2.AsyncByteStream)
        self._pipe = pipe
        self._q = q
        self._chunks = aiter(request.stream)
        #: What reading it raised, for the request to raise.
        self.error: Exception | None = None

    async def ask(self, message: dict[str, object], limit: float | None = None) -> Answer:
        """``Pipe.ask``, giving the kit each piece of the body it asks for on the way."""
        got = await self._pipe.ask(self._q, message, limit)
        while isinstance(got, PullBody):
            got = await self._pipe.ask(self._q, await self._piece(), limit)
        return got

    async def _piece(self) -> dict[str, object]:
        try:
            data = await anext(self._chunks, None)
        except Exception as error:  # noqa: BLE001  raised again by the request
            self.error = error
            return {"t": "body", "q": self._q, "failed": type(error).__name__}
        return _piece(self._q, data)


class _BlockingUpload:
    def __init__(self, pipe: Pipe, q: int, request: httpx2.Request) -> None:
        assert isinstance(request.stream, httpx2.SyncByteStream)
        self._pipe = pipe
        self._q = q
        self._chunks = iter(request.stream)
        self.error: Exception | None = None

    def ask(self, message: dict[str, object], limit: float | None = None) -> Answer:
        got = self._pipe.ask_blocking(self._q, message, limit)
        while isinstance(got, PullBody):
            got = self._pipe.ask_blocking(self._q, self._piece(), limit)
        return got

    def _piece(self) -> dict[str, object]:
        try:
            data = next(self._chunks, None)
        except Exception as error:  # noqa: BLE001  raised again by the request
            self.error = error
            return {"t": "body", "q": self._q, "failed": type(error).__name__}
        return _piece(self._q, data)


class _Pushed(httpx2.AsyncByteStream):
    """The body to send, as the kit's ``fetch`` passed it on."""

    def __init__(self, upload: _AsyncUpload, q: int) -> None:
        self._upload = upload
        self._q = q

    async def __aiter__(self) -> AsyncIterator[bytes]:
        while True:
            chunk = await self._upload.ask({"t": "push", "q": self._q})
            assert isinstance(chunk, Chunk)
            if chunk.failed is not None:
                raise httpx2.WriteError(chunk.message)
            if chunk.end:
                return
            yield base64.b64decode(chunk.data)


class _BlockingPushed(httpx2.SyncByteStream):
    def __init__(self, upload: _BlockingUpload, q: int) -> None:
        self._upload = upload
        self._q = q

    def __iter__(self) -> Iterator[bytes]:
        while True:
            chunk = self._upload.ask({"t": "push", "q": self._q})
            assert isinstance(chunk, Chunk)
            if chunk.failed is not None:
                raise httpx2.WriteError(chunk.message)
            if chunk.end:
                return
            yield base64.b64decode(chunk.data)


def _with_body(
    request: httpx2.Request, stream: httpx2.AsyncByteStream | httpx2.SyncByteStream
) -> httpx2.Request:
    return httpx2.Request(
        request.method,
        request.url,
        headers=request.headers,
        stream=stream,
        extensions=request.extensions,
    )


class Relay(httpx2.AsyncBaseTransport):
    def __init__(self, pipe: Pipe, client: str, send: Send) -> None:
        self._pipe = pipe
        self._client = client
        self._send = send

    async def handle_async_request(self, request: httpx2.Request) -> httpx2.Response:
        q = self._pipe.number()
        upload = _AsyncUpload(self._pipe, q, request) if _streamed(request) else None

        async def ask(message: dict[str, object]) -> Answer:
            if upload is None:
                return await self._pipe.ask(q, message, _limit(request))
            return await upload.ask(message, _limit(request))

        try:
            body = None if upload is not None else await request.aread()
            reply = await ask(_asked(self._client, q, request, body))
            assert isinstance(reply, Reply)
            failure: Exception | None = None
            if reply.native:
                sent = request
                if reply.streamed and upload is not None:
                    sent = _with_body(request, _Pushed(upload, q))
                try:
                    response = await self._send(sent)
                except Exception as error:  # noqa: BLE001  the kit's fetch hears it first
                    failure = error
                    reply = await ask(_lost(q, error))
                else:
                    self._pipe.natives[q] = _AsyncNative(self._pipe, q, response)
                    reply = await ask(_head(q, response))
                assert isinstance(reply, Reply)
            if reply.response is None:
                if upload is not None and upload.error is not None:
                    raise upload.error
                raise _failure(reply.failed or "read", reply.message, request, failure)
        except BaseException:
            self._pipe.drop(q)
            raise
        stream = _AsyncBody(self._pipe, q, request)
        head = reply.response
        return httpx2.Response(head.status, headers=_headers(head), stream=stream)


class BlockingRelay(httpx2.BaseTransport):
    def __init__(self, pipe: Pipe, client: str, send: BlockingSend) -> None:
        self._pipe = pipe
        self._client = client
        self._send = send

    def handle_request(self, request: httpx2.Request) -> httpx2.Response:
        q = self._pipe.number()
        limit = _limit(request)
        upload = _BlockingUpload(self._pipe, q, request) if _streamed(request) else None

        def ask(message: dict[str, object]) -> Answer:
            if upload is None:
                return self._pipe.ask_blocking(q, message, limit)
            return upload.ask(message, limit)

        try:
            body = None if upload is not None else request.read()
            reply = ask(_asked(self._client, q, request, body))
            assert isinstance(reply, Reply)
            failure: Exception | None = None
            if reply.native:
                sent = request
                if reply.streamed and upload is not None:
                    sent = _with_body(request, _BlockingPushed(upload, q))
                try:
                    response = self._send(sent)
                except Exception as error:  # noqa: BLE001  the kit's fetch hears it first
                    failure = error
                    reply = ask(_lost(q, error))
                else:
                    self._pipe.natives[q] = _BlockingNative(self._pipe, q, response)
                    reply = ask(_head(q, response))
                assert isinstance(reply, Reply)
            if reply.response is None:
                if upload is not None and upload.error is not None:
                    raise upload.error
                raise _failure(reply.failed or "read", reply.message, request, failure)
        except BaseException:
            self._pipe.loop.call_soon_threadsafe(self._pipe.drop, q)
            raise
        stream = _BlockingBody(self._pipe, q, request)
        head = reply.response
        return httpx2.Response(head.status, headers=_headers(head), stream=stream)


#: ``httpx2``'s own sending, from before ``intercept``.
_SEND = httpx2.AsyncHTTPTransport.handle_async_request
_SEND_BLOCKING = httpx2.HTTPTransport.handle_request


def relay(pipe: Pipe, client: str) -> Relay:
    """The transport of a client that was given a ``fetch``."""
    return Relay(pipe, client, partial(_SEND, httpx2.AsyncHTTPTransport()))


def blocking_relay(pipe: Pipe, client: str) -> BlockingRelay:
    return BlockingRelay(pipe, client, partial(_SEND_BLOCKING, httpx2.HTTPTransport()))


def intercept(pipe: Pipe, watched: set[str]) -> None:
    """Sends a watched client's requests to a sandbox to the kit too."""

    async def send(
        transport: httpx2.AsyncHTTPTransport, request: httpx2.Request
    ) -> httpx2.Response:
        client = ORIGIN.get()
        if client is None or client not in watched:
            return await _SEND(transport, request)
        return await Relay(pipe, client, partial(_SEND, transport)).handle_async_request(request)

    def send_blocking(transport: httpx2.HTTPTransport, request: httpx2.Request) -> httpx2.Response:
        client = ORIGIN.get()
        if client is None or client not in watched:
            return _SEND_BLOCKING(transport, request)
        return BlockingRelay(pipe, client, partial(_SEND_BLOCKING, transport)).handle_request(
            request
        )

    # By a name in a variable: the checkers allow no assignment to a method.
    for kind, name, ours in (
        (httpx2.AsyncHTTPTransport, "handle_async_request", send),
        (httpx2.HTTPTransport, "handle_request", send_blocking),
    ):
        setattr(kind, name, ours)
