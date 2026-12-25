"""Taking a snapshot of a sandbox."""

from __future__ import annotations

import uuid
from functools import partial

from .._generated import platform as operations
from .._guards import Strings
from .._stored import SnapshotFailed, SnapshotMode, StartupSpec, startup_body, strings
from .._time import Duration
from .._waiting import Deadline, Keyed, Known
from ..errors import SnapshotFailedError
from .core import AsyncCore
from .snapshots import AsyncSnapshot
from .waiting import send_keyed, settle, with_deadline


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
    known = Known(core.spell, sandbox_ids=(sandbox_id,))
    keyed = Keyed(call="sandbox.snapshot", idempotency_key=key, given=idempotency_key is not None)
    deadline = Deadline.for_wait(wait_timeout)

    async def work() -> AsyncSnapshot:
        operation = operations.snapshots_create(body, idempotency_key=key)
        send = partial(core.http.send, operation, deadline=deadline)
        made = await send_keyed(known, keyed, deadline, send)
        known.snapshot_id = made.id
        known.made = True

        async def read(hold: bool) -> None:
            nonlocal made
            again = operations.snapshots_get(made.id, wait="ready" if hold else None)
            made = await core.http.send(again, deadline=deadline)

        await settle(deadline, lambda: made.status == "creating", read)
        snapshot = AsyncSnapshot.__from_sdk__(core, made)
        state = snapshot.state
        if state.status == "ready":
            return snapshot
        why = state.error_message if isinstance(state, SnapshotFailed) else state.status
        raise SnapshotFailedError(f"Snapshot {snapshot.id} is not ready: {why}")

    return await with_deadline(f"snapshot of sandbox {sandbox_id}", known, deadline, work)
