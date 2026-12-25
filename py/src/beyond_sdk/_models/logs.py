"""Stored log lines, and counts over them. No I/O."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final, Literal, TypeAlias, get_args

from beyond_sdk._checks import check_list, is_list, reject
from beyond_sdk._generated import platform as wire
from beyond_sdk._literals import known
from beyond_sdk._models.pages import Page
from beyond_sdk._models.times import moment
from beyond_sdk.errors import ProtocolError

LogOp: TypeAlias = Literal[
    "count",
    "count_distinct",
    "sum",
    "avg",
    "min",
    "max",
    "p50",
    "p75",
    "p90",
    "p95",
    "p99",
    "p999",
]
"""A calculation over log lines."""


@dataclass(frozen=True, slots=True)
class LogCalculation:
    """What to work out over log lines.

    Attributes:
        op: The calculation.
        field: The field it is over. Every ``op`` but ``"count"`` needs one.
    """

    op: LogOp
    field: str | None = None


@dataclass(frozen=True, slots=True)
class LogSeries:
    """One line of a chart: a calculation for one group.

    Attributes:
        calculation: The calculation that was asked for.
        group: The values of the ``breakdowns`` fields that make this group.
        values: One value for each timestamp.
        total: The total over the whole span, or ``None``.
    """

    calculation: LogCalculation
    group: Mapping[str, str]
    values: tuple[float, ...]
    total: float | None = None


@dataclass(frozen=True, slots=True)
class LogCounts:
    """Counts of log lines over time.

    Attributes:
        timestamps: The start of each bucket.
        series: One entry for each calculation and group.
        complete: ``False`` when a sandbox's own search was cut: send the call again with
            ``cursor`` and add the counts and sums. Averages, distinct counts and percentiles do
            not add up. Stored logs are never cut.
        cursor: Where to go on from when not ``complete``, else ``None``.
        reaches_from: Where a sandbox's kept output begins when older output was dropped, else
            ``None``.
    """

    timestamps: tuple[datetime, ...]
    series: tuple[LogSeries, ...]
    complete: bool = True
    cursor: str | None = None
    reaches_from: datetime | None = None


LogFieldType: TypeAlias = Literal["string", "number", "boolean", "mixed", "unknown"]
"""What the values of a field of JSON log lines are."""


@dataclass(frozen=True, slots=True, kw_only=True)
class LogField:
    """A field that a program's JSON log lines carry.

    Attributes:
        name: The field's name.
        type: ``string``, ``number``, ``boolean``, ``mixed``, or ``unknown``.
        common_values: Its values as text, the commonest first. Not every value is counted.
    """

    name: str
    type: LogFieldType
    common_values: tuple[str, ...]


_AGO: Final = re.compile(r"([0-9]+)([smhd])")
_UNIT: Final = {"s": "seconds", "m": "minutes", "h": "hours", "d": "days"}


def log_time(name: str, value: str | datetime | timedelta | None) -> datetime | timedelta | None:
    """A ``since`` or ``until``: a string is how long ago (``"15m"``) or an RFC 3339 time."""
    if not isinstance(value, str):
        return value
    try:
        if ago := _AGO.fullmatch(value):
            return timedelta(**{_UNIT[ago[2]]: int(ago[1])})
        return datetime.fromisoformat(value)
    except (ValueError, OverflowError):
        reject(f'{name} is a datetime, a timedelta ago, "15m", "2h" or an RFC 3339 time.')


def check_calculations(calculations: object) -> None:
    check_list("calculations", calculations)
    if not calculations:
        reject("calculations is empty. Ask for at least one.")
    if not (is_list(calculations) and all(isinstance(c, LogCalculation) for c in calculations)):
        reject("calculations takes LogCalculation values.")


def requested_calculation(
    calculations: list[LogCalculation] | tuple[LogCalculation, ...],
    op: str,
    field: str | None,
) -> LogCalculation:
    """The calculation of a series is one the caller asked for."""
    for calculation in calculations:
        if calculation.op == op and calculation.field == field:
            return calculation
    count: Literal["count"] = "count"
    if op == count:
        return LogCalculation(count)
    msg = f"The answer has a series for {op}, which was not asked for."
    raise ProtocolError(msg)


@dataclass(frozen=True, slots=True, kw_only=True)
class StoredLogRow:
    """One stored line.

    Attributes:
        timestamp: When it was written.
        message: The line.
        level: Its level, ``""`` for a line that has none.
        stream: ``"stdout"``, ``"stderr"`` or ``""``.
        target: The part of the system it came from, such as ``"service.app"``.
        service_id: The sandbox or service that wrote it.
        execution_id: The run it belongs to, or ``None``.
        fields: The line's JSON fields, as text, or ``None``.
    """

    timestamp: datetime
    message: str
    level: LogLevel
    stream: LogStream
    target: str
    service_id: str
    execution_id: str | None = None
    fields: str | None = None


@dataclass(frozen=True, slots=True)
class StoredLogPage(Page[StoredLogRow]):
    """One page of stored lines.

    Attributes:
        retention: Nothing older than this is kept.
        clamped: The ``start`` you gave was older than ``retention`` and was moved to it.
    """

    retention: datetime = field(kw_only=True)
    clamped: bool = field(kw_only=True)


def log_row(row: wire.LogLine) -> StoredLogRow:
    stream = row.stream or ""
    return StoredLogRow(
        timestamp=moment(row.timestamp),
        message=row.message,
        level="" if not row.level else known(row.level, LOG_LEVELS) or "unknown",
        stream="" if not stream else known(stream, LOG_STREAMS) or "unknown",
        target=row.target,
        service_id=row.service_id,
        execution_id=row.execution_id,
        fields=row.fields,
    )


LogLevel: TypeAlias = Literal["", "trace", "debug", "info", "warn", "error", "fatal", "unknown"]
"""The level of a log line, ``""`` for one that has none."""


LogStream: TypeAlias = Literal["", "stdout", "stderr", "unknown"]
"""The stream a log line was written to, ``""`` for one that has none."""


LOG_LEVELS: Final = tuple[LogLevel, ...](get_args(LogLevel))


LOG_STREAMS: Final = tuple[LogStream, ...](get_args(LogStream))
