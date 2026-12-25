"""The API's words as the SDK's results, and how one it does not know yet still reads. No I/O."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Final, Literal, TypeAlias, TypeVar, get_args

LifecycleOperation: TypeAlias = Literal[
    "pause", "resume", "restart", "resize", "delete", "stop", "outbound_push", "unknown"
]
BuildErrorCode: TypeAlias = Literal[
    "builder_failed",
    "sandbox_limit",
    "builder_refused",
    "checkout_failed",
    "setup_failed",
    "setup_timeout",
    "capture_failed",
    "unknown",
]
#: Why a check of the followed branch failed.
CheckErrorCode: TypeAlias = Literal[
    "repo_connection_inactive",
    "repo_not_found",
    "branch_not_found",
    "repo_unreadable",
    "snapshot_limit",
    "snapshot_rate",
    "sandbox_limit",
    "rate",
    "forbidden",
    "conflict",
    "unknown",
]
#: Which rule a variable broke.
EnvVarReason: TypeAlias = Literal[
    "no_allowed_hosts",
    "hosts_on_setting",
    "in_url_on_setting",
    "bare_string",
    "key_shaped_setting",
    "secret_in_setting",
    "invalid_host",
    "from_with_fields",
    "unknown",
]
BuildStatus: TypeAlias = Literal["building", "capturing", "ready", "failed", "unknown"]
BrokeredSource: TypeAlias = Literal["secret", "connection", "unknown"]
OutboundMode: TypeAlias = Literal["allow_all", "deny_all", "allow_list", "unknown"]
RestoreMode: TypeAlias = Literal["memory", "filesystem"]
ActivityState: TypeAlias = Literal["active", "idle", "unknown"]
MetricUnit: TypeAlias = Literal[
    "count", "bytes", "microseconds", "hours", "gb_hours", "ratio", "seconds", "unknown"
]
StatusEventType: TypeAlias = Literal[
    "create",
    "delete",
    "sleep",
    "stop",
    "restart",
    "start",
    "wake",
    "state_changed",
    "unknown",
]
LogLevel: TypeAlias = Literal["", "trace", "debug", "info", "warn", "error", "fatal", "unknown"]
LogStream: TypeAlias = Literal["", "stdout", "stderr", "unknown"]

W = TypeVar("W", bound=str)


def known(value: str, words: Sequence[W]) -> W | None:
    """``value`` when it is one of ``words``. A caller writes ``or "unknown"`` for the rest."""
    for word in words:
        if word == value:
            return word
    return None


OPERATIONS: Final = tuple[LifecycleOperation, ...](get_args(LifecycleOperation))
BUILD_ERRORS: Final = tuple[BuildErrorCode, ...](get_args(BuildErrorCode))
CHECK_ERRORS: Final = tuple[CheckErrorCode, ...](get_args(CheckErrorCode))
BUILD_STATUSES: Final = tuple[BuildStatus, ...](get_args(BuildStatus))
BROKERS: Final = tuple[BrokeredSource, ...](get_args(BrokeredSource))
OUTBOUND_MODES: Final = tuple[OutboundMode, ...](get_args(OutboundMode))
RESTORE_MODES: Final = tuple[RestoreMode, ...](get_args(RestoreMode))
ACTIVITY_STATES: Final = tuple[ActivityState, ...](get_args(ActivityState))
METRIC_UNITS: Final = tuple[MetricUnit, ...](get_args(MetricUnit))
EVENT_TYPES: Final = tuple[StatusEventType, ...](get_args(StatusEventType))
LOG_LEVELS: Final = tuple[LogLevel, ...](get_args(LogLevel))
LOG_STREAMS: Final = tuple[LogStream, ...](get_args(LogStream))
