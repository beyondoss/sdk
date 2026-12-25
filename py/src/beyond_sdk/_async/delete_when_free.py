"""Deleting what a sandbox holds, just after that sandbox's delete.

The sandbox's delete finishes after the call returns, and until then a volume, snapshot or template
is in use.
"""

from __future__ import annotations

from typing import Final, Literal, Protocol

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.polling import AsyncDeadlineCall
from beyond_sdk._deadline import NO_DEADLINE, Deadline, got_no_answer
from beyond_sdk._generated import platform as operations
from beyond_sdk._io_async import sleep
from beyond_sdk._models.pages import following
from beyond_sdk.errors import BeyondError, NotFoundError, SnapshotInUseError, VolumeInUseError

#: How long a delete waits for sandboxes that are being deleted to let go.
_RELEASE_TIMEOUT: Final = 60.0
_HINT: Final = (
    "A sandbox that is being deleted still held it after 60 seconds: call delete() again."
)
#: Every status but those of a sandbox that is on its way out.
_NOT_DELETING: Final[
    tuple[Literal["created", "active", "degraded", "inactive", "failed", "paused"], ...]
] = (
    "created",
    "active",
    "degraded",
    "inactive",
    "failed",
    "paused",
)

_InUse = VolumeInUseError | SnapshotInUseError


class AsyncStillHeld(Protocol):
    """Whether a sandbox that is not being deleted holds what was refused."""

    async def __call__(self, refused: _InUse, deadline: Deadline, /) -> bool: ...


def _new_holder(before: _InUse, now: _InUse) -> bool:
    """Whether the refusal speaks of a holder that has not been looked at."""
    if isinstance(before, VolumeInUseError):
        return not isinstance(now, VolumeInUseError) or now.sandbox_id != before.sandbox_id
    return not isinstance(now, SnapshotInUseError) or now.sandboxes > before.sandboxes


async def delete_when_free(delete: AsyncDeadlineCall[None], stays: AsyncStillHeld) -> None:
    """Deletes.

    Refused only by sandboxes that are being deleted, it waits for them and deletes, for at most a
    minute. A delete that works the first time makes that one request.
    """
    try:
        await delete(NO_DEADLINE)
    except (VolumeInUseError, SnapshotInUseError) as error:
        refused: _InUse = error
    else:
        return
    deadline = Deadline(_RELEASE_TIMEOUT)
    looked: _InUse | None = None
    delay = 0.2
    while True:
        deleting = False
        try:
            if looked is None or _new_holder(looked, refused):
                if await stays(refused, deadline):
                    break
                looked = refused
            await sleep(deadline.clamp(delay))
            delay = min(delay * 1.5, 2.0)
            deleting = True
            await delete(deadline)
        except (VolumeInUseError, SnapshotInUseError) as error:
            refused = error
        except TimeoutError:
            refused.hint = _HINT
            break
        except BeyondError as error:
            if deadline.passed and got_no_answer(error):
                refused.hint = _HINT
                break
            if deleting:
                raise
            raise refused from error
        else:
            return
    raise refused


def volume_still_held(core: AsyncCore) -> AsyncStillHeld:
    async def stays(refused: _InUse, deadline: Deadline) -> bool:
        if not isinstance(refused, VolumeInUseError) or not refused.sandbox_id:
            return True
        try:
            sandbox = await core.http.send(
                operations.sandboxes_get(refused.sandbox_id), deadline=deadline
            )
        except NotFoundError:
            return False
        return sandbox.status in _NOT_DELETING

    return stays


def snapshot_still_held(core: AsyncCore, snapshot_id: str) -> AsyncStillHeld:
    async def stays(_: _InUse, deadline: Deadline) -> bool:
        answer = await core.http.send(
            operations.sandboxes_list(snapshot_id=snapshot_id, status=_NOT_DELETING, limit=1),
            deadline=deadline,
        )
        return bool(answer.data)

    return stays


def build_still_held(core: AsyncCore, build_id: str) -> AsyncStillHeld:
    async def stays(refused: _InUse, deadline: Deadline) -> bool:
        found = await core.http.send(operations.builds_get(build_id), deadline=deadline)
        if found.snapshot_id is None:
            return True
        return await snapshot_still_held(core, found.snapshot_id)(refused, deadline)

    return stays


def template_still_held(core: AsyncCore, template_id: str) -> AsyncStillHeld:
    """No list is filtered by template: its builds name the snapshots, and each sandbox its own."""

    async def stays(_: _InUse, deadline: Deadline) -> bool:
        snapshots: set[str] = set()
        after: str | None = None
        while True:
            builds = await core.http.send(
                operations.builds_list(template_id=template_id, after=after, limit=1000),
                deadline=deadline,
            )
            snapshots.update(item.snapshot_id for item in builds.data if item.snapshot_id)
            after = following(builds)
            if after is None:
                break
        while True:
            answer = await core.http.send(
                operations.sandboxes_list(status=_NOT_DELETING, after=after, limit=1000),
                deadline=deadline,
            )
            if any(item.source and item.source.snapshot_id in snapshots for item in answer.data):
                return True
            after = following(answer)
            if after is None:
                return False

    return stays
