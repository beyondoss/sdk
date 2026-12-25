"""One change to, or use of, a variable. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal, TypeAlias

from beyond_sdk._generated import platform as wire
from beyond_sdk._models.times import moment, optional_moment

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
