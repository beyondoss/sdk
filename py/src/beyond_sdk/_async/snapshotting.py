"""Taking a snapshot of a sandbox."""

from __future__ import annotations

import uuid
from functools import partial

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.snapshots import AsyncSnapshot
from beyond_sdk._async.unfinished import run_with_deadline, send_repeatable
from beyond_sdk._checks import Strings, strings
from beyond_sdk._deadline import Deadline, Progress, RepeatableRequest
from beyond_sdk._generated import platform as operations
from beyond_sdk._models.snapshots import SnapshotFailed, SnapshotMode, StartupSpec, startup_body
from beyond_sdk._models.times import Duration
from beyond_sdk.errors import SnapshotFailedError


async def take_snapshot(
    core: AsyncCore,
    sandbox_id: str,
    *,
    mode: SnapshotMode | None = None,
    template: str | None = None,
    tags: Strings | None = None,
    note: str | None = None,
    startup: StartupSpec | None = None,
    idempotency_key: str | None = None,
    wait_timeout: Duration | None = None,
) -> AsyncSnapshot:
    """A ready snapshot of the sandbox, or ``snapshot_failed``.

    ``memory`` (the default) keeps running programs; ``filesystem`` keeps files only. Both
    include the sandbox's data volumes. ``tags`` and ``note`` need a ``template``. Running your
    program again with the same ``idempotency_key`` returns the first snapshot.

    Returns:
        The snapshot, once it is ready.
    """
    key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
    body = operations.SnapshotsCreateBody(
        sandbox_id=sandbox_id,
        mode=mode,
        note=note,
        startup=None if startup is None else startup_body(startup),
        template=template,
        tags=None if tags is None else strings("tags", tags),
    )
    progress = Progress(core.call_name, sandbox_ids=(sandbox_id,))
    repeatable = RepeatableRequest(
        call="sandbox.snapshot", idempotency_key=key, caller_chose_key=idempotency_key is not None
    )
    deadline = Deadline.for_wait(wait_timeout)

    async def work() -> AsyncSnapshot:
        operation = operations.snapshots_create(body, idempotency_key=key)
        send = partial(core.http.send, operation, deadline=deadline)
        accepted = await send_repeatable(progress, repeatable, deadline, send)
        progress.snapshot_id = accepted.id
        progress.created = True

        snapshot = AsyncSnapshot._from_sdk(core, accepted)
        await snapshot._wait_until_captured(deadline)
        state = snapshot.state
        if state.status == "ready":
            return snapshot
        why = state.error_message if isinstance(state, SnapshotFailed) else state.status
        msg = f"Snapshot {snapshot.id} is not ready: {why}"
        raise SnapshotFailedError(msg)

    return await run_with_deadline(f"snapshot of sandbox {sandbox_id}", progress, deadline, work)
