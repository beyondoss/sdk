"""A template's builds and the branch it follows. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, TypeAlias, get_args

from beyond_sdk._generated import platform as wire
from beyond_sdk._literals import known
from beyond_sdk._models.builds import BUILD_STATUSES, BuildStatus
from beyond_sdk._models.times import optional_moment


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


def auto_rebuild(rebuild: wire.TemplateAutoRebuild | None) -> AutoRebuild | None:
    if rebuild is None:
        return None
    code = rebuild.error_code
    error = (
        None
        if code is None
        else AutoRebuildError(known(code, CHECK_ERRORS) or "unknown", rebuild.error_message or "")
    )
    return AutoRebuild(
        url=rebuild.url,
        branch=rebuild.branch,
        commit=rebuild.commit,
        checked_at=optional_moment(rebuild.checked_at),
        error=error,
    )


def latest_build(build: wire.TemplateLatestBuild | None) -> LatestBuild | None:
    if build is None:
        return None
    return LatestBuild(build.id, build.number, known(build.status, BUILD_STATUSES) or "unknown")


#: Why a check of the followed branch failed.
CheckErrorCode: TypeAlias = Literal[
    "repo_connection_inactive",
    "repo_not_found",
    "branch_not_found",
    "repo_unreadable",
    "sandbox_limit",
    "new_sandboxes_paused",
    "new_sandboxes_need_payment",
    "forbidden",
    "conflict",
    "unknown",
]
"""Why a check of a followed branch failed."""


CHECK_ERRORS: Final = tuple[CheckErrorCode, ...](get_args(CheckErrorCode))
