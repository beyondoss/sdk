"""The setup output of a running build, read from its builder: a sandbox whose ID is the build's.

The one request the SDK makes to a sandbox here; the API key never goes there.
"""

from __future__ import annotations

import base64
import binascii
import codecs
import math
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx2
import msgspec

from .._answer import api_error
from .._build_output import MOST_LINE, whole_lines
from .._generated import guest
from .._generated import platform as operations
from .._io_async import Download, download, sleep
from .._settings import Hidden
from .._state import check_exec_url
from .._time import rfc3339
from .._waiting import OUTAGE, Deadline, unanswered
from ..errors import BeyondError, JobNotFoundError, ProtocolError, TransportError
from .core import AsyncCore

#: The builder runs the setup commands as this job.
_PATH = "v1/jobs/setup/output"
#: A heartbeat comes every 5 seconds; this much silence is a cut connection.
_SILENCE = 20.0
_FRAME = msgspec.json.Decoder(guest.Frame)


@dataclass(frozen=True, slots=True)
class _Door:
    url: str
    headers: dict[str, str]


async def _door(core: AsyncCore, sandbox_id: str, deadline: Deadline) -> _Door:
    http = core.http
    found = await http.send(operations.sandboxes_get(sandbox_id), deadline=deadline)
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
    if found.traffic_access_token is not None:
        headers["beyond-traffic-access-token"] = Hidden(found.traffic_access_token)
    own_url, preview_url = found.exec_url, found.preview_url
    ports = tuple(found.http_ports or ())
    url = check_exec_url(
        sandbox_id, exec_url, own=own_url, preview_url=preview_url, http_ports=ports
    )
    return _Door(url + _PATH, headers)


def _bytes(text: str) -> bytes:
    try:
        return base64.b64decode(text, validate=True)
    except binascii.Error:
        msg = "The builder sent output that is not base64."
        raise ProtocolError(msg) from None


def _too_long() -> ProtocolError:
    return ProtocolError(f"The builder sent a line over {MOST_LINE} bytes.")


async def _lines(answer: Download, deadline: Deadline) -> AsyncIterator[bytes]:
    pending = bytearray()
    while (chunk := await answer.chunk(deadline.left)) is not None:
        lines = whole_lines(pending, chunk)
        if lines is None:
            raise _too_long()
        for line in lines:
            yield line
    if pending:
        yield bytes(pending)


async def builder_output(
    core: AsyncCore, build_id: str, deadline: Deadline
) -> AsyncIterator[tuple[str, bool]]:
    """The output from its start to its end, as ``(text, something was dropped before it)``.

    A cut connection is followed on from the last byte given; after a minute without any answer
    it raises ``transport``.

    Yields:
        Pairs of text and whether output before it was dropped.
    """
    decoders = {
        stream: codecs.getincrementaldecoder("utf-8")("replace") for stream in ("stdout", "stderr")
    }
    offset = 0
    mark: str | None = None
    dropped = False
    lost_since: float | None = None
    delay = 0.2
    refused = False
    while True:
        try:
            door = await _door(core, build_id, deadline)
            params: dict[str, str | int] = {"scope": "default", "follow": "true", "offset": offset}
            if mark is not None:
                params["mark"] = mark
            client = core.http.direct()
            request = client.build_request(
                "GET",
                door.url,
                params=params,
                headers=door.headers,
                timeout=httpx2.Timeout(max(0.001, min(_SILENCE, deadline.left))),
            )
            async with download(client, request) as answer:
                status = answer.status
                if status != 200:
                    said = bytearray()
                    while (chunk := await answer.chunk(deadline.left)) is not None:
                        said += chunk
                        if len(said) > MOST_LINE:
                            raise _too_long()
                    error = api_error(status, bytes(said), None, "/" + _PATH, core.spell)
                    if status == 401 and not refused:
                        refused = True
                    else:
                        raise error
                else:
                    async for line in _lines(answer, deadline):
                        lost_since, delay = None, 0.2
                        if deadline.passed:
                            raise TimeoutError
                        try:
                            frame = _FRAME.decode(line)
                        except (msgspec.MsgspecError, UnicodeDecodeError, RecursionError):
                            msg = "The builder sent a line this SDK cannot read."
                            raise ProtocolError(msg) from None
                        if frame.attached is not None:
                            mark = frame.attached.mark
                            dropped = dropped or frame.attached.from_ > offset
                            offset = frame.attached.from_
                        if frame.gap is not None:
                            offset += frame.gap
                            dropped = True
                        for stream, sent in (("stdout", frame.stdout), ("stderr", frame.stderr)):
                            if sent is None:
                                continue
                            data = _bytes(sent)
                            offset += len(data)
                            text = decoders[stream].decode(data)
                            if text:
                                yield text, dropped
                                dropped = False
                        if frame.error is not None:
                            msg = f"The builder's job: {frame.error}."
                            raise JobNotFoundError(msg)
                        if frame.exit_code is not None or frame.signal is not None:
                            return
        except BeyondError as error:
            # Before the job was reached the caller asks what became of the build.
            if mark is None or not unanswered(error) or error.code == "protocol":
                raise
        except (httpx2.HTTPError, OSError):
            pass  # followed on below; its frames hold the headers, so it is not kept
        now = time.monotonic()
        lost_since = now if lost_since is None else lost_since
        if now - lost_since > OUTAGE:
            msg = f"The connection to the builder of build {build_id} failed."
            raise TransportError(msg)
        await sleep(deadline.pause(delay))
        delay = min(delay * 1.5, 2.0)
