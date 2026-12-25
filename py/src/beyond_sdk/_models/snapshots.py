"""What a snapshot is, and what to run before one is taken. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Required, TypeAlias, TypedDict

from beyond_sdk._checks import known_fields, string_fields
from beyond_sdk._generated import platform as wire
from beyond_sdk._models.times import Duration, optional_moment, whole_seconds

SnapshotMode: TypeAlias = Literal["memory", "filesystem"]
"""What a snapshot keeps: running programs and files, or files only."""


SnapshotStatus: TypeAlias = Literal["creating", "ready", "failed"]
"""Where a snapshot is in its capture."""


class StartupSpec(TypedDict, total=False):
    """A program to start, and wait for, before a snapshot is taken.

    Both commands run as root through ``sh -c``, and the sandbox is left as they leave it.
    They are stored: put no secret in them.

    Attributes:
        command: Starts the program.
        ready_command: Exits 0 once the program is ready. Tried again and again until then.
        timeout: How long to wait for that, in whole seconds. Left out, the API's default.
    """

    command: Required[str]
    ready_command: Required[str]
    timeout: Duration


@dataclass(frozen=True, slots=True)
class SnapshotCreating:
    """A snapshot that is being captured.

    Attributes:
        status: ``"creating"``.
    """

    status: Literal["creating"] = "creating"


@dataclass(frozen=True, slots=True)
class SnapshotReady:
    """A snapshot that sandboxes can start from.

    Attributes:
        size_bytes: What it stores, which it is billed for.
        stored_at: When billing for its storage began.
        status: ``"ready"``.
    """

    size_bytes: int
    stored_at: datetime | None
    status: Literal["ready"] = "ready"


@dataclass(frozen=True, slots=True)
class SnapshotFailed:
    """A snapshot whose capture failed.

    Attributes:
        error_message: Why, in words.
        status: ``"failed"``.
    """

    error_message: str
    status: Literal["failed"] = "failed"


@dataclass(frozen=True, slots=True)
class SnapshotUnknown:
    """A snapshot in a state that is newer than this SDK.

    Attributes:
        api_status: The API's own word for it.
        status: ``"unknown"``.
    """

    api_status: str
    status: Literal["unknown"] = "unknown"


SnapshotState: TypeAlias = SnapshotCreating | SnapshotReady | SnapshotFailed | SnapshotUnknown
"""The state of a snapshot. ``status`` tells which kind it is."""


def startup_body(startup: StartupSpec) -> wire.SnapshotStartup:
    fields = known_fields("startup", startup, ("command", "ready_command", "timeout"))
    string_fields("startup", fields, ("command", "ready_command"))
    timeout = startup.get("timeout")
    return wire.SnapshotStartup(
        command=startup["command"],
        ready_command=startup["ready_command"],
        timeout_seconds=None if timeout is None else whole_seconds("startup timeout", timeout),
    )


def snapshot_state(snapshot: wire.Snapshot) -> SnapshotState:
    match snapshot.status:
        case "creating":
            return SnapshotCreating()
        case "failed":
            return SnapshotFailed(snapshot.error_message or "")
        case "ready":
            return SnapshotReady(snapshot.size_bytes or 0, optional_moment(snapshot.stored_at))
        case other:
            return SnapshotUnknown(other)


def snapshot_mode(value: str | None) -> SnapshotMode | Literal["unknown"]:
    match value:
        case "memory" | "filesystem":
            return value
        case _:
            return "unknown"
