"""Deleting what a sandbox holds, just after that sandbox's delete.

The sandbox's delete finishes after the call returns, and until then a volume, snapshot or template
is in use.
"""

from __future__ import annotations

from typing import Final, Literal, Protocol

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.waiting import AsyncTimed
from beyond_sdk._generated import platform as operations
from beyond_sdk._io_async import sleep
from beyond_sdk._pages import following
from beyond_sdk._waiting import FOREVER, Deadline, unanswered
from beyond_sdk.errors import BeyondError, NotFoundError, SnapshotInUseError, VolumeInUseError

#: How long a delete waits for sandboxes that are being deleted to let go.
_LET_GO: Final = 60.0
_HINT: Final = (
    "A sandbox that is being deleted still held it after 60 seconds: call delete() again."
)
#: Every status but those of a sandbox that is on its way out.
_STAYING: Final[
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


class AsyncStays(Protocol):
    """Whether a sandbox that is not being deleted holds what was refused."""

    async def __call__(self, refused: _InUse, deadline: Deadline, /) -> bool: ...


def _moved(before: _InUse, now: _InUse) -> bool:
    """Whether the refusal speaks of a holder that has not been looked at."""
    if isinstance(before, VolumeInUseError):
        return not isinstance(now, VolumeInUseError) or now.sandbox_id != before.sandbox_id
    return not isinstance(now, SnapshotInUseError) or now.sandboxes > before.sandboxes


async def delete_when_free(delete: AsyncTimed[None], stays: AsyncStays) -> None:
    """Deletes.

    Refused only by sandboxes that are being deleted, it waits for them and deletes, for at most a
    minute. A delete that works the first time makes that one request.
    """
    try:
        await delete(FOREVER)
    except (VolumeInUseError, SnapshotInUseError) as error:
        refused: _InUse = error
    else:
        return
    deadline = Deadline(_LET_GO)
    looked: _InUse | None = None
    delay = 0.2
    while True:
        deleting = False
        try:
            if looked is None or _moved(looked, refused):
                if await stays(refused, deadline):
                    break
                looked = refused
            await sleep(deadline.pause(delay))
            delay = min(delay * 1.5, 2.0)
            deleting = True
            await delete(deadline)
        except (VolumeInUseError, SnapshotInUseError) as error:
            refused = error
        except TimeoutError:
            refused.hint = _HINT
            break
        except BeyondError as error:
            if deadline.passed and unanswered(error):
                refused.hint = _HINT
                break
            if deleting:
                raise
            raise refused from error
        else:
            return
    raise refused


def volume_stays(core: AsyncCore) -> AsyncStays:
    async def stays(refused: _InUse, deadline: Deadline) -> bool:
        if not isinstance(refused, VolumeInUseError) or not refused.sandbox_id:
            return True
        try:
            found = await core.http.send(
                operations.sandboxes_get(refused.sandbox_id), deadline=deadline
            )
        except NotFoundError:
            return False
        return found.status in _STAYING

    return stays


def snapshot_stays(core: AsyncCore, snapshot_id: str) -> AsyncStays:
    async def stays(_: _InUse, deadline: Deadline) -> bool:
        found = await core.http.send(
            operations.sandboxes_list(snapshot_id=snapshot_id, status=_STAYING, limit=1),
            deadline=deadline,
        )
        return bool(found.data)

    return stays


def build_stays(core: AsyncCore, build_id: str) -> AsyncStays:
    async def stays(refused: _InUse, deadline: Deadline) -> bool:
        found = await core.http.send(operations.builds_get(build_id), deadline=deadline)
        if found.snapshot_id is None:
            return True
        return await snapshot_stays(core, found.snapshot_id)(refused, deadline)

    return stays


def template_stays(core: AsyncCore, template_id: str) -> AsyncStays:
    """No list is filtered by template: its builds name the snapshots, and each sandbox its own."""

    async def stays(_: _InUse, deadline: Deadline) -> bool:
        snapshots: set[str] = set()
        after: str | None = None
        while True:
            builds = await core.http.send(
                operations.builds_list(template_id=template_id, after=after, limit=1000),
                deadline=deadline,
            )
            snapshots.update(one.snapshot_id for one in builds.data if one.snapshot_id)
            after = following(builds)
            if after is None:
                break
        while True:
            found = await core.http.send(
                operations.sandboxes_list(status=_STAYING, after=after, limit=1000),
                deadline=deadline,
            )
            if any(one.source and one.source.snapshot_id in snapshots for one in found.data):
                return True
            after = following(found)
            if after is None:
                return False

    return stays
