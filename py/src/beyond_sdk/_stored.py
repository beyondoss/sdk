"""The public results of snapshots, volumes, templates and builds, and how the API's answer
becomes one. No I/O.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal, NotRequired, Required, TypeAlias, TypedDict

from ._generated import platform as wire
from ._guards import is_list
from ._options import known_fields, whole_seconds
from ._time import optional_moment
from .errors import BadInputError, ProtocolError

Order: TypeAlias = Literal["newest", "oldest"]
SnapshotMode: TypeAlias = Literal["memory", "filesystem"]
SnapshotStatus: TypeAlias = Literal["creating", "ready", "failed"]


class BuildRepo(TypedDict):
    """The code a build checks out, from a code host connected to your workspace."""

    url: str
    ref: NotRequired[str]
    #: Build exactly this commit (40 hex digits).
    sha: NotRequired[str]
    #: Which connection, when more than one can read the repository.
    connection_id: NotRequired[str]


class StartupSpec(TypedDict, total=False):
    """Start a program and wait until ``ready_command`` exits 0, before capturing."""

    command: Required[str]
    ready_command: Required[str]
    #: Default 60 seconds. Whole seconds.
    timeout: float | timedelta


@dataclass(frozen=True, slots=True)
class SnapshotCreating:
    status: Literal["creating"] = "creating"


@dataclass(frozen=True, slots=True)
class SnapshotReady:
    size_bytes: int
    stored_at: datetime | None
    status: Literal["ready"] = "ready"


@dataclass(frozen=True, slots=True)
class SnapshotFailed:
    error_message: str
    status: Literal["failed"] = "failed"


@dataclass(frozen=True, slots=True)
class SnapshotUnknown:
    """A state newer than this SDK, with the API's spelling."""

    api_status: str
    status: Literal["unknown"] = "unknown"


SnapshotState: TypeAlias = SnapshotCreating | SnapshotReady | SnapshotFailed | SnapshotUnknown


@dataclass(frozen=True, slots=True)
class BuildPending:
    status: Literal["building", "capturing"]


@dataclass(frozen=True, slots=True)
class BuildReady:
    snapshot_id: str
    status: Literal["ready"] = "ready"


@dataclass(frozen=True, slots=True)
class BuildFailed:
    #: ``setup_failed``, ``checkout_failed``, ... or ``unknown``.
    error_code: str
    error_message: str
    exit_code: int | None
    status: Literal["failed"] = "failed"


@dataclass(frozen=True, slots=True)
class BuildUnknown:
    """A state newer than this SDK, with the API's spelling."""

    api_status: str
    status: Literal["unknown"] = "unknown"


BuildState: TypeAlias = BuildPending | BuildReady | BuildFailed | BuildUnknown


@dataclass(frozen=True, slots=True)
class BuildOutput:
    """The stored setup text and output. ``text`` is empty until the build's commands end;
    ``truncated`` says that only the end (the last 64 KiB) was kept.
    """

    setup: str | None
    text: str
    truncated: bool


@dataclass(frozen=True, slots=True)
class BuiltRepo:
    url: str
    #: What was asked for.
    ref: str | None
    #: The commit that was checked out; absent until it is.
    sha: str | None
    commit_title: str | None
    connection_id: str | None


@dataclass(frozen=True, slots=True)
class AutoRebuildError:
    code: str
    message: str


@dataclass(frozen=True, slots=True)
class AutoRebuild:
    """What a template with Auto-rebuild on follows, and how its last check went."""

    url: str
    branch: str
    #: The last commit a build was started for.
    commit: str | None
    #: ``None`` while the first check is due.
    checked_at: datetime | None
    #: Of the last check. It is tried again in an hour.
    error: AutoRebuildError | None


@dataclass(frozen=True, slots=True)
class DefaultBuild:
    id: str
    number: int
    snapshot_id: str


@dataclass(frozen=True, slots=True)
class LatestBuild:
    id: str
    number: int
    status: str


_CHECK_ERRORS = frozenset(
    {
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
    }
)
_BUILD_ERRORS = frozenset(
    {
        "builder_failed",
        "sandbox_limit",
        "builder_refused",
        "checkout_failed",
        "setup_failed",
        "setup_timeout",
        "capture_failed",
    }
)
_BUILD_STATUSES = frozenset({"building", "capturing", "ready", "failed"})


def strings(name: str, value: object) -> list[str]:
    """A list or tuple of strings. A ``str`` is refused: it is a sequence of its letters."""
    if is_list(value):
        found = [item for item in value if isinstance(item, str)]
        if len(found) == len(value):
            return found
    raise BadInputError(f"{name} must be a list or tuple of strings.")


def startup_body(startup: StartupSpec) -> wire.SnapshotStartup:
    known_fields("startup", startup, ("command", "ready_command", "timeout"))
    seconds = whole_seconds("startup timeout", startup.get("timeout", 60))
    return wire.SnapshotStartup(
        command=startup["command"],
        ready_command=startup["ready_command"],
        timeout_seconds=seconds,
    )


def repo_body(repo: BuildRepo) -> wire.BuildRepoInput:
    known_fields("repo", repo, ("url", "ref", "sha", "connection_id"))
    return wire.BuildRepoInput(
        url=repo["url"],
        ref=repo.get("ref"),
        sha=repo.get("sha"),
        connection_id=repo.get("connection_id"),
    )


def snapshot_state(found: wire.Snapshot) -> SnapshotState:
    match found.status:
        case "creating":
            return SnapshotCreating()
        case "failed":
            return SnapshotFailed(found.error_message or "")
        case "ready":
            return SnapshotReady(found.size_bytes or 0, optional_moment(found.stored_at))
        case other:
            return SnapshotUnknown(other)


def snapshot_mode(value: str | None) -> SnapshotMode | Literal["unknown"]:
    match value:
        case "memory" | "filesystem":
            return value
        case _:
            return "unknown"


def build_state(found: wire.Build) -> BuildState:
    match found.status:
        case "building" | "capturing" as status:
            return BuildPending(status)
        case "ready":
            if found.snapshot_id is None:
                raise ProtocolError(f"Build {found.id} is ready but names no snapshot.")
            return BuildReady(found.snapshot_id)
        case "failed":
            code = found.error_code or ""
            return BuildFailed(
                code if code in _BUILD_ERRORS else "unknown",
                found.error_message or "",
                found.exit_code,
            )
        case other:
            return BuildUnknown(other)


def build_output(found: wire.Build) -> BuildOutput | None:
    # A saved sandbox ran nothing: there is nothing to be refused.
    if found.setup is None and found.output is None and found.source != "sandbox":
        return None
    return BuildOutput(found.setup, found.output or "", found.output_truncated or False)


def built_repo(repo: wire.BuildRepo | None) -> BuiltRepo | None:
    if repo is None:
        return None
    return BuiltRepo(repo.url, repo.ref, repo.sha, repo.commit_title, repo.connection_id)


def auto_rebuild(found: wire.TemplateAutoRebuild | None) -> AutoRebuild | None:
    if found is None:
        return None
    code = found.error_code
    error = (
        None
        if code is None
        else AutoRebuildError(
            code if code in _CHECK_ERRORS else "unknown", found.error_message or ""
        )
    )
    return AutoRebuild(
        found.url, found.branch, found.commit, optional_moment(found.checked_at), error
    )


def latest_build(found: wire.TemplateLatestBuild | None) -> LatestBuild | None:
    if found is None:
        return None
    status = found.status if found.status in _BUILD_STATUSES else "unknown"
    return LatestBuild(found.id, found.number, status)
