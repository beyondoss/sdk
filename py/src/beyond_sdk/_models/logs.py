"""Stored log lines, and counts over them. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Final, Literal, TypeAlias, get_args

from beyond_sdk._generated import platform as wire
from beyond_sdk._literals import known
from beyond_sdk._models.pages import Page
from beyond_sdk._models.times import moment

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
        complete: Always ``True``: stored logs are never cut.
        cursor: Always ``None``, as nothing is left to read.
    """

    timestamps: tuple[datetime, ...]
    series: tuple[LogSeries, ...]
    complete: bool = True
    cursor: str | None = None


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
