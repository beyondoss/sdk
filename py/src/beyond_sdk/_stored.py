"""The public results of snapshots, volumes, templates and builds. No I/O.

Each is made from the API's answer here.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal, NotRequired, Required, TypeAlias, TypedDict

from beyond_sdk._generated import platform as wire
from beyond_sdk._guards import is_list
from beyond_sdk._options import known_fields, string_fields, whole_seconds
from beyond_sdk._time import Duration, optional_moment
from beyond_sdk._words import (
    BUILD_ERRORS,
    BUILD_STATUSES,
    CHECK_ERRORS,
    BuildErrorCode,
    BuildStatus,
    CheckErrorCode,
    known,
)
from beyond_sdk.errors import BadInputError, ProtocolError

Order: TypeAlias = Literal["newest", "oldest"]
"""Which end of a list comes first."""
SnapshotMode: TypeAlias = Literal["memory", "filesystem"]
"""What a snapshot keeps: running programs and files, or files only."""
SnapshotStatus: TypeAlias = Literal["creating", "ready", "failed"]
"""Where a snapshot is in its capture."""


class BuildRepo(TypedDict):
    """The code a build checks out, from a code host connected to your workspace.

    Attributes:
        url: ``https://<host>/<owner>/<name>``.
        ref: A branch, tag or commit sha. Left out, the default branch.
        sha: Build exactly this commit, 40 hex digits.
        connection_id: Which connection to read it with, when more than one can.
    """

    url: str
    ref: NotRequired[str]
    sha: NotRequired[str]
    connection_id: NotRequired[str]


class StartupSpec(TypedDict, total=False):
    """A program to start, and wait for, before a snapshot is taken.

    Both commands run as root through ``sh -c``, and the sandbox is left as they leave it.

    Attributes:
        command: Starts the program.
        ready_command: Exits 0 once the program is ready. Tried again and again until then.
        timeout: How long to wait for that, in whole seconds. Left out, 60.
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


@dataclass(frozen=True, slots=True)
class BuildPending:
    """A build that is still running.

    Attributes:
        status: ``"building"`` while the commands run, ``"capturing"`` while the disk is saved.
    """

    status: Literal["building", "capturing"]


@dataclass(frozen=True, slots=True)
class BuildReady:
    """A build that sandboxes can start from.

    Attributes:
        snapshot_id: Its saved disk.
        status: ``"ready"``.
    """

    snapshot_id: str
    status: Literal["ready"] = "ready"


@dataclass(frozen=True, slots=True)
class BuildFailed:
    """A build that failed.

    Attributes:
        error_code: What kind of failure.
        error_message: Why, in words.
        exit_code: What the setup commands exited with, or ``None``.
        status: ``"failed"``.
    """

    error_code: BuildErrorCode
    error_message: str
    exit_code: int | None
    status: Literal["failed"] = "failed"


@dataclass(frozen=True, slots=True)
class BuildUnknown:
    """A build in a state that is newer than this SDK.

    Attributes:
        api_status: The API's own word for it.
        status: ``"unknown"``.
    """

    api_status: str
    status: Literal["unknown"] = "unknown"


BuildState: TypeAlias = BuildPending | BuildReady | BuildFailed | BuildUnknown
"""The state of a build. ``status`` tells which kind it is."""


@dataclass(frozen=True, slots=True, kw_only=True)
class BuildOutput:
    """The stored setup commands and output of a build.

    Attributes:
        setup: The commands, or ``None`` for a build without any.
        text: What they printed. Empty until they end.
        truncated: Only the end of the output was kept.
    """

    setup: str | None
    text: str
    truncated: bool


@dataclass(frozen=True, slots=True, kw_only=True)
class BuiltRepo:
    """The repository a build checked out.

    Attributes:
        url: The repository.
        ref: What was asked for, or ``None`` for the default branch.
        sha: The commit that was checked out, or ``None`` until it is.
        commit_title: The first line of its message, or ``None``.
        connection_id: The connection it was read with, or ``None``.
    """

    url: str
    ref: str | None
    sha: str | None
    commit_title: str | None
    connection_id: str | None


@dataclass(frozen=True, slots=True)
class AutoRebuildError:
    """Why the last check of a followed branch failed.

    Attributes:
        code: What kind of failure.
        message: Why, in words.
    """

    code: CheckErrorCode
    message: str


@dataclass(frozen=True, slots=True, kw_only=True)
class AutoRebuild:
    """What a template with Auto-rebuild on follows, and how its last check went.

    Attributes:
        url: The repository.
        branch: The branch.
        commit: The last commit a build was started for, or ``None``.
        checked_at: When it was last checked, or ``None`` while the first check is due.
        error: Why that check failed, or ``None``. It is tried again later.
    """

    url: str
    branch: str
    commit: str | None
    checked_at: datetime | None
    error: AutoRebuildError | None


@dataclass(frozen=True, slots=True)
class DefaultBuild:
    """The build that a start by the template's name uses.

    Attributes:
        id: The build's ID.
        number: Its number in the template.
        snapshot_id: Its saved disk.
    """

    id: str
    number: int
    snapshot_id: str


@dataclass(frozen=True, slots=True)
class LatestBuild:
    """The highest-numbered build of a template.

    Attributes:
        id: The build's ID.
        number: Its number in the template.
        status: What became of it.
    """

    id: str
    number: int
    status: BuildStatus


def strings(name: str, value: object) -> list[str]:
    """A list or tuple of strings. A ``str`` is refused: it is a sequence of its letters."""
    if is_list(value):
        found = [item for item in value if isinstance(item, str)]
        if len(found) == len(value):
            return found
    msg = f"{name} must be a list or tuple of strings."
    raise BadInputError(msg)


def startup_body(startup: StartupSpec) -> wire.SnapshotStartup:
    fields = known_fields("startup", startup, ("command", "ready_command", "timeout"))
    string_fields("startup", fields, ("command", "ready_command"))
    seconds = whole_seconds("startup timeout", startup.get("timeout", 60))
    return wire.SnapshotStartup(
        command=startup["command"],
        ready_command=startup["ready_command"],
        timeout_seconds=seconds,
    )


def repo_body(repo: BuildRepo) -> wire.BuildRepoInput:
    fields = known_fields("repo", repo, ("url", "ref", "sha", "connection_id"))
    string_fields("repo", fields, ("url",), ("ref", "sha", "connection_id"))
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
                msg = f"Build {found.id} is ready but names no snapshot."
                raise ProtocolError(msg)
            return BuildReady(found.snapshot_id)
        case "failed":
            return BuildFailed(
                known(found.error_code or "", BUILD_ERRORS) or "unknown",
                found.error_message or "",
                found.exit_code,
            )
        case other:
            return BuildUnknown(other)


def build_output(found: wire.Build) -> BuildOutput | None:
    # A saved sandbox ran nothing: there is nothing to be refused.
    if found.setup is None and found.output is None and found.source != "sandbox":
        return None
    return BuildOutput(
        setup=found.setup, text=found.output or "", truncated=found.output_truncated or False
    )


def built_repo(repo: wire.BuildRepo | None) -> BuiltRepo | None:
    if repo is None:
        return None
    return BuiltRepo(
        url=repo.url,
        ref=repo.ref,
        sha=repo.sha,
        commit_title=repo.commit_title,
        connection_id=repo.connection_id,
    )


def auto_rebuild(found: wire.TemplateAutoRebuild | None) -> AutoRebuild | None:
    if found is None:
        return None
    code = found.error_code
    error = (
        None
        if code is None
        else AutoRebuildError(known(code, CHECK_ERRORS) or "unknown", found.error_message or "")
    )
    return AutoRebuild(
        url=found.url,
        branch=found.branch,
        commit=found.commit,
        checked_at=optional_moment(found.checked_at),
        error=error,
    )


def latest_build(found: wire.TemplateLatestBuild | None) -> LatestBuild | None:
    if found is None:
        return None
    return LatestBuild(found.id, found.number, known(found.status, BUILD_STATUSES) or "unknown")
