"""What a build checks out, how far it is and what it printed. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, Literal, NotRequired, TypeAlias, TypedDict, get_args

from beyond_sdk._checks import known_fields, string_fields
from beyond_sdk._generated import platform as wire
from beyond_sdk._literals import BuildErrorCode, known
from beyond_sdk.errors import ProtocolError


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


def repo_body(repo: BuildRepo) -> wire.BuildRepoInput:
    fields = known_fields("repo", repo, ("url", "ref", "sha", "connection_id"))
    string_fields("repo", fields, ("url",), ("ref", "sha", "connection_id"))
    return wire.BuildRepoInput(
        url=repo["url"],
        ref=repo.get("ref"),
        sha=repo.get("sha"),
        connection_id=repo.get("connection_id"),
    )


def build_state(build: wire.Build) -> BuildState:
    match build.status:
        case "building" | "capturing" as status:
            return BuildPending(status)
        case "ready":
            if build.snapshot_id is None:
                msg = f"Build {build.id} is ready but names no snapshot."
                raise ProtocolError(msg)
            return BuildReady(build.snapshot_id)
        case "failed":
            return BuildFailed(
                known(build.error_code or "", BUILD_ERRORS) or "unknown",
                build.error_message or "",
                build.exit_code,
            )
        case other:
            return BuildUnknown(other)


def build_output(build: wire.Build) -> BuildOutput | None:
    # A saved sandbox ran nothing: there is nothing to be refused.
    if build.setup is None and build.output is None and build.source != "sandbox":
        return None
    return BuildOutput(
        setup=build.setup, text=build.output or "", truncated=build.output_truncated or False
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


BuildStatus: TypeAlias = Literal["building", "capturing", "ready", "failed", "unknown"]
"""What became of a build."""


BUILD_ERRORS: Final = tuple[BuildErrorCode, ...](get_args(BuildErrorCode))


BUILD_STATUSES: Final = tuple[BuildStatus, ...](get_args(BuildStatus))
