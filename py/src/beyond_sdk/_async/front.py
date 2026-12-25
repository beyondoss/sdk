"""The way to one sandbox: which address and token each request gets, and what a refusal means.

``beyond-execd`` asks before every attempt (``address``) and after a refusal (``answered``).
"""

from __future__ import annotations

import contextlib
import time
from datetime import UTC, datetime

import beyond_execd as execd
import httpx2
import msgspec

from beyond_sdk._async.sandbox_access import AsyncReachable, new_exec_token
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._deadline import Deadline
from beyond_sdk._http.answer import api_error
from beyond_sdk._http.front import (
    AHEAD_LIMIT,
    ASK_EVERY,
    REFUSALS,
    RETRY_FOR,
    TOKEN_LIFETIME,
    Grant,
    deleted,
    due,
    next_step,
    pause_before,
    resuming,
    usable,
    why_blocked,
)
from beyond_sdk._io_async import LoopLock, in_background, send_and_read, sleep
from beyond_sdk._models.secret import Secret
from beyond_sdk.errors import (
    BadInputError,
    BeyondError,
    ConflictError,
    NotFoundError,
    RequestTimeoutError,
    TransportError,
    UnavailableError,
)

#: A cheap request that changes nothing: a folder is not hashed.
_PROBE = "v1/files/stat?path=%2F"
#: How long one probe may take.
_PROBE_LIMIT = 60.0


class _Addressed(execd.Address):
    """An address that remembers what it was made with."""

    __slots__ = ("grant", "traffic")

    def __init__(self, grant: Grant, traffic: Secret | None) -> None:
        headers = {"authorization": f"Bearer {grant.token.reveal()}"}
        if traffic is not None:
            headers["beyond-traffic-access-token"] = traffic.reveal()
        try:
            super().__init__(grant.url, headers)
        finally:
            headers.clear()
        self.grant = grant
        self.traffic = traffic


class _Probe(msgspec.Struct):
    """The members of a refusal that are read."""

    class Said(msgspec.Struct):
        code: str = ""

    error: Said


def _shown(secret: Secret | None) -> str | None:
    return None if secret is None else secret.reveal()


def _until(deadline: float | None) -> Deadline:
    """The engine's deadline, in ``time.monotonic()``, as the SDK's."""
    return Deadline(float("inf") if deadline is None else max(0.0, deadline - time.monotonic()))


class AsyncApiFront:
    """What the API says stands between this program and one sandbox.

    One command token is kept until it is refused or nearly over, and only one request for it is in
    flight however many commands wait.
    """

    def __init__(self, sandbox: AsyncReachable) -> None:
        self._sandbox = sandbox
        self._grant: Grant | None = None
        #: Rises on ``forget``, so a token asked for before it is not kept.
        self._epoch = 0
        self._lock = LoopLock()
        #: Whether a renewal that nobody waits for is on its way.
        self._renewing = False
        self._asked_why = -float("inf")
        #: The address the last request went to, for a message.
        self.url: str | None = None
        #: The keys being watched, and whether a request with one was given an address.
        self._watched: dict[str, bool] = {}

    def watch(self, key: str) -> None:
        """Notes from now whether a request with this idempotency key may have left."""
        self._watched[key] = False

    def sent(self, key: str) -> bool:
        return self._watched.get(key, False)

    def unwatch(self, key: str) -> None:
        self._watched.pop(key, None)

    def forget(self) -> None:
        """Drop the token, as after a revoke or a delete."""
        self._epoch += 1
        self._grant = None

    def prefetch(self) -> None:
        """Gets a token behind the caller's back.

        A failure is not lost: the next request asks again, and raises.
        """
        if not self._renewing:
            self._renewing = True
            in_background(self._renew_ahead)

    async def _renew_ahead(self) -> None:
        try:
            with contextlib.suppress(Exception):
                await self._renew(Deadline(AHEAD_LIMIT))
        finally:
            self._renewing = False

    async def _renew(self, deadline: Deadline) -> None:
        async with self._lock(deadline.left) as entered:
            grant = self._grant
            if entered and (grant is None or due(grant, self._now()) <= 0):
                await self._new_grant(deadline)

    async def address(self, request: execd.Outgoing, deadline: float | None) -> execd.Address:
        until = _until(deadline)
        if request.once:
            # Its body can be sent one time, so what can be waited out is waited out first.
            await self._wait_until_reachable(request.began, until)
        address = self._addressed(await self._granted(until))
        key = request.idempotency_key
        if key is not None and key in self._watched:
            self._watched[key] = True
        return address

    async def answered(
        self,
        request: execd.Outgoing,
        refused: execd.Refused,
        address: execd.Address,
        deadline: float | None,
    ) -> bool:
        if not isinstance(address, _Addressed):
            return False
        return await self._again(
            refused.status,
            refused.code,
            address,
            attempt=refused.attempt,
            began=request.began,
            deadline=_until(deadline),
        )

    def _addressed(self, grant: Grant) -> _Addressed:
        self.url = grant.url
        return _Addressed(grant, self._sandbox._traffic)

    async def _again(
        self,
        status: int,
        code: str,
        sent: _Addressed,
        *,
        attempt: int,
        began: float,
        deadline: Deadline,
    ) -> bool:
        """Whether to send a refused request again. Raises when the sandbox says why it cannot."""
        elapsed = time.monotonic() - began
        fresh = sent.grant.got_at > began
        step = next_step(status, code, attempt=attempt, elapsed=elapsed, new_token=fresh)
        if step == "new_token":
            if self._grant is sent.grant:
                self._grant = None
            return True
        if step == "read_again":
            # The edge's: the sandbox may have been made private since it was read.
            await self._raise_if_blocked(deadline)
            return _shown(self._sandbox._traffic) != _shown(sent.traffic)
        if step == "conflict":
            await self._raise_if_blocked(deadline)
            if not resuming(self._sandbox.state) or elapsed >= RETRY_FOR or deadline.passed:
                return False
            # Nothing ran: the resume has not reached it yet.
            await sleep(min(pause_before(attempt), deadline.left))
            return True
        if step == "give_up" or deadline.passed:
            return False
        if attempt == 1 or time.monotonic() - self._asked_why >= ASK_EVERY:
            self._asked_why = time.monotonic()
            await self._raise_if_blocked(deadline)
        await sleep(min(pause_before(attempt), deadline.left))
        return True

    async def _raise_if_blocked(self, deadline: Deadline) -> None:
        """Reads the sandbox, and raises why it cannot answer when waiting will not help."""
        sandbox = self._sandbox
        try:
            await sandbox._read(deadline)
        except NotFoundError as error:
            gone = deleted(sandbox.id)
            gone.status, gone.request_id = error.status, error.request_id
            raise gone from error
        except BeyondError:
            return
        why = why_blocked(sandbox.id, sandbox.state)
        if why is not None:
            raise why

    async def _granted(self, deadline: Deadline) -> Grant:
        """The token to send. One nearly over is renewed behind the caller's back."""
        grant = self._grant
        if grant is not None and usable(grant, self._now()):
            if due(grant, self._now()) <= 0:
                self.prefetch()
            return grant
        async with self._lock(deadline.left) as entered:
            if not entered:
                msg = f"No time was left to get a command token for sandbox {self._sandbox.id}."
                raise RequestTimeoutError(msg)
            grant = self._grant
            if grant is not None and usable(grant, self._now()):
                return grant
            return await self._new_grant(deadline)

    def _now(self) -> float:
        """The time on the API's clock, which judges when a token ends."""
        now = time.time()
        said = self._sandbox._core.http.server_time(now)
        return now if said is None else said

    async def _new_grant(self, deadline: Deadline) -> Grant:
        """Asks the API for a token, waiting out a failure that passes."""
        started = time.monotonic()
        attempt = 0
        clock_was_off = False
        while True:
            attempt += 1
            epoch = self._epoch
            expires_at = datetime.fromtimestamp(self._now(), UTC) + TOKEN_LIFETIME
            try:
                token = await new_exec_token(self._sandbox, expires_at, deadline)
            except BadInputError as error:
                # This clock was set back since the API was last heard. The refusal carries the
                # API's time, so once more, by that.
                if clock_was_off or "expires_at must be in the future" not in str(error):
                    raise
                clock_was_off = True
                continue
            except ConflictError:
                # A token is refused so to a sandbox on its way out.
                await self._raise_if_blocked(deadline)
                raise
            except BeyondError as error:
                pause = pause_before(attempt)
                waited = time.monotonic() - started
                if not error.retryable or waited >= RETRY_FOR or pause >= deadline.left:
                    raise
                await sleep(pause)
                continue
            grant = Grant(
                url=token.exec_url,
                token=token.token,
                expires_at=token.expires_at.timestamp(),
                got_at=time.monotonic(),
            )
            if epoch == self._epoch:
                self._grant = grant
            return grant

    async def _wait_until_reachable(self, began: float, deadline: Deadline) -> None:
        """Asks something that can be repeated until the sandbox takes a request."""
        attempt = 0
        while True:
            attempt += 1
            sent = self._addressed(await self._granted(deadline))
            status, body = await self._probe(sent, began, deadline)
            if status not in REFUSALS:
                return
            try:
                code = msgspec.json.decode(body, type=_Probe).error.code
            except msgspec.MsgspecError:
                code = ""
            if await self._again(
                status, code, sent, attempt=attempt, began=began, deadline=deadline
            ):
                continue
            if status == 409:
                return
            if status == 404:
                msg = f"Sandbox {self._sandbox.id} cannot be reached."
                raise UnavailableError(msg, status=status)
            call_name = self._sandbox._core.call_name
            raise api_error(status, body, None, f"/{_PROBE}", call_name)

    async def _probe(self, sent: _Addressed, began: float, deadline: Deadline) -> tuple[int, bytes]:
        """The status and body of one probe. A connection that fails is tried again."""
        attempt = 0
        while True:
            attempt += 1
            client = self._sandbox._core.http.direct()
            url = sent.grant.url + _PROBE
            self._sandbox._core.http.tell_request("GET", url)
            request = client.build_request("GET", url)
            request.headers["authorization"] = f"Bearer {sent.grant.token.reveal()}"
            if sent.traffic is not None:
                request.headers["beyond-traffic-access-token"] = sent.traffic.reveal()
            try:
                response, body = await send_and_read(
                    client, request, httpx2.Auth(), min(_PROBE_LIMIT, deadline.left)
                )
            except (TimeoutError, httpx2.HTTPError, OSError) as cause:
                drop_tracebacks(cause)
                pause = pause_before(attempt)
                if time.monotonic() - began >= RETRY_FOR or pause >= deadline.left:
                    msg = f"Sandbox {self._sandbox.id} could not be reached: nothing was sent."
                    raise TransportError(msg) from cause
                await sleep(pause)
                continue
            finally:
                del request
            self._sandbox._core.http.tell_response("GET", url, response.status_code, None)
            return response.status_code, body or b""
