"""The public results of limits, stored logs and variable events. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, TypeAlias

from beyond_sdk._generated import platform as wire
from beyond_sdk._pages import Page
from beyond_sdk._time import moment, optional_moment
from beyond_sdk._words import LOG_LEVELS, LOG_STREAMS, LogLevel, LogStream, known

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
"""A limit of your plan."""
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
    """One limit of your plan.

    Attributes:
        name: Which limit. ``"unknown"`` is one newer than this SDK.
        api_name: The API's own name for it.
        value: The limit: a number, whether a feature is on, or a word.
        used: How much of it is used, or ``None`` where that is not counted.
        remaining: How much is left, or ``None``.
        increase_cost: What raising it by one costs, or ``None`` if it cannot be bought.
    """

    name: LimitName | Literal["unknown"]
    api_name: str
    value: int | bool | str
    used: int | None = None
    remaining: int | None = None
    increase_cost: str | None = None


def limit(
    api_name: str,
    *,
    value: int | bool | str,
    used: int | None,
    remaining: int | None = None,
    increase_cost: str | None = None,
) -> Limit:
    for name in _LIMITS:
        if name == api_name:
            return Limit(name, api_name, value, used, remaining, increase_cost)
    return Limit("unknown", api_name, value, used, remaining, increase_cost)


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


EnvAction: TypeAlias = Literal["set", "rotate", "delete", "refused", "used"]
"""What happened to a variable."""


@dataclass(frozen=True, slots=True, kw_only=True)
class EnvEvent:
    """One change to, or use of, a variable. It never holds a value.

    Attributes:
        id: The event's ID.
        at: When it happened, or first happened.
        action: What happened. ``"unknown"`` is an action newer than this SDK.
        key: The variable's name.
        actor_id: The account or API key that did it, or ``None``.
        host: The host a secret was sent to, or was refused for.
        reason: Why a use was refused, as the API spells it.
        count: How many times the same refusal or use happened.
        secret: ``False`` for a setting, which programs could read.
        allowed_hosts: Where the secret could go after a ``set`` or ``rotate``.
        generation: The variable's version after the change.
        first_at: When the first of ``count`` happened.
        last_at: When the last of ``count`` happened.
    """

    id: str
    at: datetime
    action: EnvAction | Literal["unknown"]
    key: str
    actor_id: str | None = None
    host: str | None = None
    reason: str | None = None
    count: int | None = None
    secret: bool | None = None
    allowed_hosts: tuple[str, ...] | None = None
    generation: int | None = None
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
