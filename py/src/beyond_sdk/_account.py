"""The public results of limits, stored logs and variable events. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, TypeAlias, TypedDict

from ._generated import platform as wire
from ._pages import Page
from ._time import moment, optional_moment
from ._words import LOG_LEVELS, LOG_STREAMS, LogLevel, LogStream, known

LimitName: TypeAlias = Literal[
    "max_apps",
    "max_team_members",
    "max_team_member_invites",
    "max_live_sandboxes",
    "sandbox_creates_per_minute",
    "max_sandbox_vcpus",
    "max_sandbox_memory_mb",
    "max_snapshots",
    "max_volumes",
    "max_volume_gib",
    "max_snapshot_gib",
    "snapshot_creates_per_minute",
    "notification_integrations",
    "notification_webhooks",
    "log_integrations",
    "chat_support",
]
_LIMITS: tuple[LimitName, ...] = (
    "max_apps",
    "max_team_members",
    "max_team_member_invites",
    "max_live_sandboxes",
    "sandbox_creates_per_minute",
    "max_sandbox_vcpus",
    "max_sandbox_memory_mb",
    "max_snapshots",
    "max_volumes",
    "max_volume_gib",
    "max_snapshot_gib",
    "snapshot_creates_per_minute",
    "notification_integrations",
    "notification_webhooks",
    "log_integrations",
    "chat_support",
)


@dataclass(frozen=True, slots=True)
class Limit:
    #: ``unknown`` is a limit newer than this SDK: ``api_name`` has it.
    name: LimitName | Literal["unknown"]
    api_name: str
    value: int | bool | str
    used: int | None = None
    remaining: int | None = None
    #: What raising it by one costs, when it can be bought.
    increase_cost: str | None = None


def limit(
    api_name: str,
    value: int | bool | str,
    used: int | None,
    remaining: int | None = None,
    increase_cost: str | None = None,
) -> Limit:
    for name in _LIMITS:
        if name == api_name:
            return Limit(name, api_name, value, used, remaining, increase_cost)
    return Limit("unknown", api_name, value, used, remaining, increase_cost)


class OfSandbox(TypedDict):
    sandbox_id: str


class OfApp(TypedDict):
    app_id: str


class OfService(TypedDict):
    service_id: str


#: Whose stored logs: exactly one.
LogSubject: TypeAlias = OfSandbox | OfApp | OfService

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


@dataclass(frozen=True, slots=True)
class LogCalculation:
    """What to compute. Every ``op`` but ``count`` takes a ``field``."""

    op: LogOp
    field: str | None = None


@dataclass(frozen=True, slots=True)
class LogSeries:
    """One line of a chart: a calculation for one group."""

    calculation: LogCalculation
    group: Mapping[str, str]
    values: tuple[float, ...]
    total: float | None = None


@dataclass(frozen=True, slots=True)
class LogCounts:
    timestamps: tuple[datetime, ...]
    series: tuple[LogSeries, ...]
    #: Stored logs are never cut, so this is always true here.
    complete: bool = True
    cursor: str | None = None


@dataclass(frozen=True, slots=True)
class StoredLogRow:
    """One stored line."""

    timestamp: datetime
    message: str
    #: ``""`` for a line that has none.
    level: LogLevel
    stream: LogStream
    target: str
    service_id: str
    execution_id: str | None = None
    #: The line's JSON fields, as text.
    fields: str | None = None


@dataclass(frozen=True, slots=True)
class StoredLogPage(Page[StoredLogRow]):
    #: Nothing older than this is kept.
    retention: datetime = field(kw_only=True)
    #: The ``start`` you gave was older than ``retention``, and was moved to it.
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


EnvAction: TypeAlias = Literal["set", "rotate", "delete", "refused", "used"]


@dataclass(frozen=True, slots=True, kw_only=True)
class EnvEvent:
    """One change to, or use of, a variable. Never a value."""

    id: str
    at: datetime
    action: EnvAction | Literal["unknown"]
    key: str
    actor_id: str | None = None
    host: str | None = None
    #: Why a use was refused, as the API spells it.
    reason: str | None = None
    count: int | None = None
    #: ``False``: a setting, which the program could read.
    secret: bool | None = None
    #: Where the secret could go after this ``set`` or ``rotate``.
    allowed_hosts: tuple[str, ...] | None = None
    #: The variable's generation after the change.
    generation: int | None = None
    #: When the first and last of ``count`` refusals or uses happened.
    first_at: datetime | None = None
    last_at: datetime | None = None


def env_event(event: wire.EnvEvent) -> EnvEvent:
    action: EnvAction | Literal["unknown"]
    match event.action:
        case "set" | "rotate" | "delete" | "refused" | "used":
            action = event.action
        case _:
            action = "unknown"
    return EnvEvent(
        id=event.id,
        at=moment(event.at),
        action=action,
        key=event.key,
        actor_id=event.actor_id,
        host=event.host,
        reason=event.reason,
        count=event.count,
        secret=event.secret,
        allowed_hosts=None if event.allowed_hosts is None else tuple(event.allowed_hosts),
        generation=event.generation,
        first_at=optional_moment(event.first_at),
        last_at=optional_moment(event.last_at),
    )
