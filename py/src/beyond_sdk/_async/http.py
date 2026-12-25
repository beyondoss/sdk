"""The one door to the API: the key, the host, redirects, timeouts and retries."""

from __future__ import annotations

import time
from collections.abc import Callable
from email.utils import parsedate_to_datetime
from typing import TypeVar
from urllib.parse import urlsplit

import httpx2

from beyond_sdk._base_error import BeyondError
from beyond_sdk._call_names import CallNames
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._deadline import NO_DEADLINE, Deadline
from beyond_sdk._generated.platform import Operation
from beyond_sdk._http.answer import api_error, decode_body
from beyond_sdk._http.auth import KeyAuth
from beyond_sdk._http.retry import HOLD, Attempts, never_sent, retry_after
from beyond_sdk._http.settings import Settings, call_headers
from beyond_sdk._io_async import Pool, send_and_read, sleep
from beyond_sdk._models.hooks import RequestInfo, ResponseInfo
from beyond_sdk.errors import ProtocolError, RequestTimeoutError, TransportError

A = TypeVar("A")
#: What a streamed line reads as, which ``send`` does not do.
F = TypeVar("F")

#: Raised before anything of the request is sent: refused, TLS, the proxy.
_NEVER_CONNECTED = (
    httpx2.ConnectError,
    httpx2.ConnectTimeout,
    httpx2.ProxyError,
    httpx2.PoolTimeout,
)


class AsyncHttp:
    """One client's way to the API: its key, its settings and its connections."""

    def __init__(
        self,
        settings: Settings,
        *,
        http_client: httpx2.AsyncClient | None,
        on_request: Callable[[RequestInfo], None] | None,
        on_response: Callable[[ResponseInfo], None] | None,
        call_name: CallNames,
    ) -> None:
        self.call_name = call_name
        self._settings = settings
        self._auth = KeyAuth(settings.api_key)
        self._pool = Pool(http_client)
        self._on_request = on_request
        self._on_response = on_response
        #: How far the API's clock is ahead of this machine's, from its last answer.
        self._ahead: float | None = None

    async def close(self) -> None:
        """Close the connections."""
        await self._pool.close()

    def direct(self) -> httpx2.AsyncClient:
        """The connections, for a request to a sandbox. It adds no API key."""
        return self._pool.client()

    def tell_request(self, method: str, url: str) -> None:
        """Tells ``on_request`` of a request about to be sent, to the API or to a sandbox."""
        if self._on_request is not None:
            self._on_request(RequestInfo(method=method, url=url))

    def tell_response(self, method: str, url: str, status: int, request_id: str | None) -> None:
        """Tells ``on_response`` of an answer."""
        if self._on_response is not None:
            self._on_response(
                ResponseInfo(method=method, url=url, status=status, request_id=request_id)
            )

    def server_time(self, at: float) -> float | None:
        """The API's clock at ``at`` of this machine's, or ``None`` until it has answered.

        Up to a second and the answer's travel time less than it said.

        Returns:
            The API's time in seconds since the epoch, or ``None``.
        """
        return None if self._ahead is None else at + self._ahead

    @property
    def base_url(self) -> str:
        return self._settings.base_url

    @property
    def tenant_id(self) -> str | None:
        return self._settings.tenant_id

    async def send(
        self,
        operation: Operation[A, F],
        *,
        once: bool = False,
        single: bool = False,
        deadline: Deadline = NO_DEADLINE,
    ) -> A:
        """The answer of a 2xx, or a raised ``BeyondError``.

        ``once`` marks a write whose repeat would be refused although the first try worked.
        ``single`` makes one attempt, whatever ``max_retries`` says. Nothing is sent, waited for
        or retried past ``deadline``.

        Returns:
            The body of the answer, as the type the request names.
        """
        try:
            return await self._send(operation, once=once, single=single, deadline=deadline)
        except BaseException as error:
            if not isinstance(error, Exception):
                # An interrupt: the frames below hold the body, and so what it carries.
                drop_tracebacks(error)
                del operation
            raise

    async def _send(
        self, operation: Operation[A, F], *, once: bool, single: bool, deadline: Deadline
    ) -> A:
        headers = call_headers(operation.headers)
        if self._settings.tenant_id is not None:  # a call may name its own workspace
            headers.setdefault("x-tenant-id", self._settings.tenant_id)
        if operation.upload is not None:
            headers["content-type"] = operation.upload
        elif operation.body is not None:
            headers["content-type"] = "application/json"
        url = self._settings.base_url + operation.target
        attempts = Attempts(
            method=operation.method,
            path=operation.path,
            has_key="idempotency-key" in headers,
            once=once,
            retries=0 if single else self._settings.max_retries,
        )
        while True:
            result, after = await self._attempt(operation, url, headers, deadline)
            if not isinstance(result, BeyondError):
                return result[0]
            if attempts.deleted_before(result):
                return operation.answer(b"")
            wait = attempts.wait_before_retry(result, after)
            if wait is None:
                raise result
            if wait >= deadline.left:
                attempts.give_up(result)
                raise result
            await sleep(wait)

    async def _attempt(
        self, operation: Operation[A, F], url: str, headers: dict[str, str], deadline: Deadline
    ) -> tuple[tuple[A] | BeyondError, float | None]:
        """One attempt: the answer, or the error and its ``Retry-After``."""
        method = operation.method
        path = urlsplit(url).path
        what = f"{method} {path}"
        if deadline.passed:
            return RequestTimeoutError(f"No time was left for {what}."), None
        self.tell_request(method, url)
        client = self._pool.client()
        request = client.build_request(method, url, headers=headers, content=operation.body)
        limit = self._settings.request_timeout
        if any(name == "wait" for name, _ in operation.query):
            limit += HOLD
        limit = min(limit, deadline.left)
        try:
            response, data = await send_and_read(client, request, self._auth, limit)
        except (TimeoutError, httpx2.TimeoutException) as cause:
            error: BeyondError = RequestTimeoutError(f"No answer to {what}.")
            return _failed(error, cause), None
        except (httpx2.HTTPError, OSError) as cause:
            host = urlsplit(url).netloc
            error = TransportError(
                f"No connection to {host} could be made for {what}."
                if isinstance(cause, _NEVER_CONNECTED)
                else f"The connection to {host} failed during {what}."
            )
            return _failed(error, cause), None
        return self._answered(operation, response, data, url=url)

    def _answered(
        self,
        operation: Operation[A, F],
        response: httpx2.Response,
        data: bytes | None,
        *,
        url: str,
    ) -> tuple[tuple[A] | BeyondError, float | None]:
        """What an answer that came means."""
        method = operation.method
        path = urlsplit(url).path
        what = f"{method} {path}"
        status = response.status_code
        request_id = response.headers.get("x-request-id")
        self._set_clock(response.headers.get("date"))
        self.tell_response(method, url, status, request_id)
        if data is None:
            message = f"The answer to {what} is over 64 MiB, or compressed twice, and was refused."
            return ProtocolError(message, status=status, request_id=request_id), None
        if 300 <= status < 400:
            # Following it could hand the API key to another host.
            message = f"{what} was answered with a redirect, which is refused."
            return ProtocolError(message, status=status, request_id=request_id), None
        if not 200 <= status < 300:
            error = api_error(status, data, request_id, path, self.call_name)
            return error, retry_after(response.headers.get("retry-after"), time.time())
        value = decode_body(operation.answer, data, what=what, status=status, request_id=request_id)
        if isinstance(value, ProtocolError):
            return value, None
        return (value,), None

    def _set_clock(self, date: str | None) -> None:
        if date is None:
            return
        try:
            said = parsedate_to_datetime(date)
        except (ValueError, OverflowError):
            return
        # A year at an edge would overflow the arithmetic done with it.
        if 1970 <= said.year < 9000:
            self._ahead = said.timestamp() - time.time()


def _failed(error: BeyondError, cause: BaseException) -> BeyondError:
    """``error`` for the transport's ``cause``, whose frames hold the headers sent."""
    drop_tracebacks(cause)
    error.__cause__ = cause
    if isinstance(cause, _NEVER_CONNECTED):
        never_sent(error)
    return error
