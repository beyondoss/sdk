"""The setup output of a running build, read from its builder: a sandbox whose ID is the build's.

The one request the SDK makes to a sandbox here; the API key never goes there.
"""

from __future__ import annotations

import codecs
import contextlib
import math
import time
from collections.abc import AsyncGenerator, AsyncIterator, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx2
import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._build_log import MAX_LINE, split_lines
from beyond_sdk._deadline import OUTAGE, Deadline, got_no_answer
from beyond_sdk._generated import guest
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SandboxDetail
from beyond_sdk._http.answer import api_error
from beyond_sdk._http.auth import check_exec_url
from beyond_sdk._io_async import Download, download, send_and_read, sleep
from beyond_sdk._models.secret import Hidden
from beyond_sdk._models.times import rfc3339
from beyond_sdk.errors import BeyondError, JobNotFoundError, ProtocolError, TransportError

#: The builder runs the setup commands as this job.
_JOB = "v1/jobs/setup"
_PATH = f"{_JOB}/output"
#: The builder sends heartbeats far more often: this much silence is a cut connection.
_SILENCE = 20.0
_FRAME = msgspec.json.Decoder(guest.Frame)


@dataclass(frozen=True, slots=True)
class _BuilderEndpoint:
    url: str
    headers: dict[str, str]


async def _builder(core: AsyncCore, sandbox_id: str, deadline: Deadline) -> SandboxDetail:
    """The builder's sandbox, once it is no longer starting: before then it has no output."""
    delay = 0.2
    while True:
        operation = operations.sandboxes_get(sandbox_id, wait="active")
        sandbox = await core.http.send(operation, deadline=deadline)
        if sandbox.status != "created":
            return sandbox
        await sleep(deadline.clamp(delay))
        delay = min(delay * 1.5, 2.0)


async def _builder_endpoint(
    core: AsyncCore, sandbox_id: str, deadline: Deadline
) -> _BuilderEndpoint:
    http = core.http
    sandbox = await _builder(core, sandbox_id, deadline)
    now = time.time()
    server = http.server_time(now)
    expires = datetime.fromtimestamp(now if server is None else server, UTC) + timedelta(minutes=10)
    body = operations.SandboxesExecTokenBody(expires_at=rfc3339("expires_at", expires))
    operation = operations.sandboxes_exec_token(sandbox_id, body)
    minted = await http.send(operation, deadline=deadline)
    exec_url = minted.exec_url
    headers: dict[str, str] = {
        "authorization": Hidden(f"Bearer {minted.token}"),
        # The deadline is looked at as each line comes, and a silent build sends one this often.
        "keepalive-ping-interval": "5" if deadline.left == math.inf else "1",
    }
    if sandbox.traffic_access_token is not None:
        headers["beyond-traffic-access-token"] = Hidden(sandbox.traffic_access_token)
    own_url, preview_url = sandbox.exec_url, sandbox.preview_url
    ports = tuple(sandbox.http_ports or ())
    url = check_exec_url(
        sandbox_id, exec_url, own=own_url, preview_url=preview_url, http_ports=ports
    )
    return _BuilderEndpoint(url, headers)


def _too_long() -> ProtocolError:
    return ProtocolError(f"The builder sent a line over {MAX_LINE} bytes.")


async def _lines(answer: Download, deadline: Deadline) -> AsyncIterator[bytes]:
    pending = bytearray()
    while (chunk := await answer.chunk(deadline.left)) is not None:
        lines = split_lines(pending, chunk)
        if lines is None:
            raise _too_long()
        for line in lines:
            yield line
    if pending:
        yield bytes(pending)


class _OutputCursor:
    """How far the output has been read, across the connections that it takes."""

    def __init__(self) -> None:
        self._decoders = {
            stream: codecs.getincrementaldecoder("utf-8")("replace")
            for stream in ("stdout", "stderr")
        }
        self.offset = 0
        #: Names the output, so that a later connection goes on in the same one.
        self.mark: str | None = None
        self._dropped = False

    def take(self, frame: guest.Frame) -> Iterator[tuple[str, bool]]:
        """Moves past one frame.

        Yields:
            Its text, and whether output before it was dropped.
        """
        if frame.attached is not None:
            self.mark = frame.attached.mark
            self._dropped = self._dropped or frame.attached.from_ > self.offset
            self.offset = frame.attached.from_
        if frame.gap is not None:
            self.offset += frame.gap
            self._dropped = True
        for stream, data in (("stdout", frame.stdout), ("stderr", frame.stderr)):
            if data is None:
                continue
            self.offset += len(data)
            text = self._decoders[stream].decode(data)
            if text:
                yield text, self._dropped
                self._dropped = False


def _request(
    client: httpx2.AsyncClient,
    endpoint: _BuilderEndpoint,
    cursor: _OutputCursor,
    deadline: Deadline,
) -> httpx2.Request:
    params: dict[str, str | int] = {"scope": "default", "follow": "true", "offset": cursor.offset}
    if cursor.mark is not None:
        params["mark"] = cursor.mark
    return client.build_request(
        "GET",
        endpoint.url + _PATH,
        params=params,
        headers=endpoint.headers,
        timeout=httpx2.Timeout(max(0.001, min(_SILENCE, deadline.left))),
    )


async def _reach(
    core: AsyncCore, build_id: str, cursor: _OutputCursor, deadline: Deadline
) -> tuple[httpx2.AsyncClient, _BuilderEndpoint]:
    """The builder, ready to be followed: until it has the job, this raises.

    A request to follow sent to a builder that is still coming up can be held until it is gone.

    Returns:
        What follows it, and where to.
    """
    endpoint = await _builder_endpoint(core, build_id, deadline)
    client = core.http.direct()
    if cursor.mark is not None:
        return client, endpoint  # it was followed before
    request = client.build_request(
        "GET", endpoint.url + _JOB, params={"scope": "default"}, headers=endpoint.headers
    )
    limit = min(_SILENCE, deadline.left)
    asked = request.method, str(request.url)
    core.http.tell_request(*asked)
    response, body = await send_and_read(client, request, httpx2.Auth(), limit)
    core.http.tell_response(*asked, response.status_code, None)
    if response.status_code != 200:
        raise api_error(response.status_code, body or b"", None, "/" + _JOB, core.call_name)
    return client, endpoint


async def _refusal(core: AsyncCore, answer: Download, deadline: Deadline) -> BeyondError:
    """The error that an answer other than 200 stands for."""
    body = bytearray()
    while (chunk := await answer.chunk(deadline.left)) is not None:
        body += chunk
        if len(body) > MAX_LINE:
            raise _too_long()
    return api_error(answer.status, bytes(body), None, "/" + _PATH, core.call_name)


def _frame(line: bytes) -> guest.Frame:
    try:
        return _FRAME.decode(line)
    except (msgspec.MsgspecError, UnicodeDecodeError, RecursionError):
        msg = "The builder sent a line this SDK cannot read."
        raise ProtocolError(msg) from None


@contextlib.asynccontextmanager
async def _followed(core: AsyncCore, request: httpx2.Request) -> AsyncGenerator[Download, None]:
    """The answer to ``request``, told to the client's hooks.

    Yields:
        The answer, its body not read yet.
    """
    asked = request.method, str(request.url)
    core.http.tell_request(*asked)
    async with download(core.http.direct(), request) as answer:
        core.http.tell_response(*asked, answer.status, None)
        yield answer


async def builder_output(
    core: AsyncCore, build_id: str, deadline: Deadline
) -> AsyncIterator[tuple[str, bool]]:
    """The output from its start to its end, as ``(text, something was dropped before it)``.

    A cut connection is followed on from the last byte given; after a minute without any answer
    it raises ``transport``.

    Yields:
        Pairs of text and whether output before it was dropped.
    """
    cursor = _OutputCursor()
    lost_since: float | None = None
    delay = 0.2
    refused = False
    while True:
        try:
            client, endpoint = await _reach(core, build_id, cursor, deadline)
            async with _followed(core, _request(client, endpoint, cursor, deadline)) as answer:
                if answer.status != 200:
                    error = await _refusal(core, answer, deadline)
                    if answer.status == 401 and not refused:
                        refused = True
                    else:
                        raise error
                else:
                    async for line in _lines(answer, deadline):
                        lost_since, delay = None, 0.2
                        if deadline.passed:
                            raise TimeoutError
                        frame = _frame(line)
                        for given in cursor.take(frame):
                            yield given
                        if frame.error is not None:
                            msg = f"The builder's job: {frame.error}."
                            raise JobNotFoundError(msg)
                        if frame.exit_code is not None or frame.signal is not None:
                            return
        except BeyondError as error:
            # Before the job was reached the caller asks what became of the build.
            if cursor.mark is None or not got_no_answer(error) or error.code == "protocol":
                raise
        except (httpx2.HTTPError, OSError):
            pass  # followed on below; its frames hold the headers, so it is not kept
        now = time.monotonic()
        lost_since = now if lost_since is None else lost_since
        if now - lost_since > OUTAGE:
            msg = f"The connection to the builder of build {build_id} failed."
            raise TransportError(msg)
        await sleep(deadline.clamp(delay))
        delay = min(delay * 1.5, 2.0)
