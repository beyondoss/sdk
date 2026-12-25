"""The limits of your plan. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, Literal, TypeAlias, get_args

from beyond_sdk._literals import known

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

BuyableLimit: TypeAlias = Literal["max_apps", "max_team_members", "max_team_member_invites"]
"""A limit that ``beyond.limits.increase`` can buy one more of."""


_LIMITS: Final = tuple[LimitName, ...](get_args(LimitName))


@dataclass(frozen=True, slots=True)
class Limit:
    """One limit of your plan.

    Attributes:
        name: Which limit. ``"unknown"`` is one newer than this SDK.
        api_name: The API's own name for it.
        value: The limit: a number, whether a feature is on, or a word.
        used: How much of it is used, or ``None`` where that is not counted.
        remaining: How much is left, or ``None``.
        increase_cost: What one more costs in US dollars, or ``None`` if it cannot be bought.
    """

    name: LimitName | Literal["unknown"]
    api_name: str
    value: int | bool | str
    used: int | None = None
    remaining: int | None = None
    increase_cost: str | None = None


def limit_of(
    api_name: str,
    *,
    value: int | bool | str,
    used: int | None,
    remaining: int | None = None,
    increase_cost: str | None = None,
) -> Limit:
    name = known(api_name, _LIMITS) or "unknown"
    return Limit(name, api_name, value, used, remaining, increase_cost)
