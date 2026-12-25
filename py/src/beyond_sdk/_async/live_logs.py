"""The live logs of one sandbox: the engine's readers, which alone reconnect, over every scope."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from types import TracebackType
from typing import Literal, Self

import beyond_execd as execd
from beyond_execd import LogEntry, LogLine, Reconnecting

from beyond_sdk._async.guest import AsyncGuest, AsyncTranslated
from beyond_sdk._checks import Strings
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.logs import (
    LogCalculation,
    LogCounts,
    LogField,
    LogFieldType,
    LogSeries,
    check_calculations,
    log_time,
    requested_calculation,
)
from beyond_sdk._models.times import Duration
from beyond_sdk.errors import ProtocolError

_NO_LINES_HINT = (
    "Logs hold the output of jobs, not of exec or shell commands. Run the program with "
    "sandbox.jobs.start() to see its output here."
)


class AsyncLogs(SDKHandle):
    """The entries of one ``logs()``, iterated once, and where the read is.

    Leaving the loop or the ``with`` block closes the connection. A followed read that drops is
    opened again from its cursor, with no line lost or doubled.
    """

    _stream: execd.AsyncLogStream
    _entries: AsyncTranslated[LogEntry]
    _lines: bool
    _hint: str | None

    @classmethod
    def _from_sdk(cls, stream: execd.AsyncLogStream, guest: AsyncGuest) -> Self:
        made = cls.__new__(cls)
        made._stream = stream
        made._entries = AsyncTranslated(stream, guest)
        made._lines = False
        made._hint = None
        return made

    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> LogEntry:
        try:
            entry = await anext(self._entries)
        except StopAsyncIteration:
            self._hint = None if self._lines else _NO_LINES_HINT
            raise
        self._lines = self._lines or isinstance(entry, LogLine)
        return entry

    async def aclose(self) -> None:
        """Close the connection."""
        await self._stream.aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.aclose()

    @property
    def cursor(self) -> str | None:
        """Where you have read to: pass it back as ``cursor``, with the same filters, to go on."""
        return self._stream.cursor

    @property
    def before(self) -> str | None:
        """Where the entries older than this read's begin: pass it back as ``before``."""
        return self._stream.before

    @property
    def truncated(self) -> bool:
        """Whether a ``tail`` holds fewer lines than asked because the answer was cut."""
        return self._stream.truncated

    @property
    def skipped_long_lines(self) -> int:
        """Lines too long to search that a ``query`` left out, so far."""
        return self._stream.skipped_long_lines

    @property
    def hint(self) -> str | None:
        """Set once a read has ended without a single line: where else to look."""
        return self._hint


def open_logs(
    guest: AsyncGuest,
    *,
    query: str | None,
    job: str | Strings | None,
    run: int | None,
    stream: Literal["stdout", "stderr", "both"] | None,
    since: str | datetime | timedelta | None,
    until: str | datetime | timedelta | None,
    tail: int | None,
    limit: float | None,
    context: int | None,
    follow: bool,
    all_scopes: bool,
    cursor: str | None,
    before: str | None,
    busy_timeout: Duration | None,
    on_reconnecting: Callable[[Reconnecting], object] | None,
) -> AsyncLogs:
    """A read of the logs. It sends nothing until it is iterated."""
    start, end = log_time("since", since), log_time("until", until)
    with guest.translating_now():
        source = guest.engine.logs(
            query=query,
            job=job,
            run=run,
            stream=stream,
            since=start,
            until=end,
            tail=tail,
            limit=limit,
            context=context,
            follow=follow,
            all_scopes=all_scopes,
            cursor=cursor,
            before=before,
            busy_timeout=busy_timeout,
            on_reconnecting=on_reconnecting,
        )
    return AsyncLogs._from_sdk(source, guest)


async def count_live_logs(
    guest: AsyncGuest,
    *,
    start: datetime,
    end: datetime,
    calculations: list[LogCalculation] | tuple[LogCalculation, ...],
    query: str | None,
    breakdowns: Strings | None,
    granularity: Duration | None,
    cursor: str | None,
) -> LogCounts:
    """Counts over the live logs of every scope."""
    check_calculations(calculations)
    async with guest.translating():
        got = await guest.engine.count_logs(
            since=start,
            until=end,
            query=query,
            granularity=granularity,
            calculations=[execd.LogCalculation(c.op, c.field) for c in calculations],
            breakdowns=breakdowns,
            all_scopes=True,
            cursor=cursor,
        )
    series = tuple(
        LogSeries(
            requested_calculation(calculations, each.api_op, each.field),
            each.group,
            each.values,
            each.total,
        )
        for each in got.series
    )
    return LogCounts(got.timestamps, series, not got.more, got.cursor, got.reaches_from)


class _Seen:
    def __init__(self, kind: LogFieldType) -> None:
        self.kind: LogFieldType = kind
        self.values: dict[str, int] = {}


def _add(seen: dict[str, _Seen], page: execd.LogFields) -> None:
    for field in page.fields:
        known = seen.setdefault(field.name, _Seen(field.type))
        if known.kind != field.type:
            known.kind = "mixed"
        for value in field.values:
            known.values[value.value] = known.values.get(value.value, 0) + value.count


async def live_log_fields(guest: AsyncGuest) -> tuple[LogField, ...]:
    """Reads every page of the fields, so that none is left out by a cut search."""
    seen: dict[str, _Seen] = {}
    cursor: str | None = None
    while True:
        async with guest.translating():
            page = await guest.engine.log_fields(all_scopes=True, cursor=cursor)
        _add(seen, page)
        if not page.more:
            break
        if page.cursor is None or page.cursor == cursor:
            msg = "The fields answer says there is more and gives nowhere to go on from."
            raise ProtocolError(msg)
        cursor = page.cursor
    return tuple(
        LogField(
            name=name,
            type=field.kind,
            common_values=tuple(sorted(field.values, key=field.values.__getitem__, reverse=True)),
        )
        for name, field in seen.items()
    )
