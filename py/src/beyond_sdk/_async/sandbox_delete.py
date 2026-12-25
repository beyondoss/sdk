"""Deleting a sandbox: by ID, and at the end of a ``with`` block."""

from __future__ import annotations

import builtins
from collections.abc import Sequence
from functools import partial

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.sandbox_handle import AsyncHandle, if_match
from beyond_sdk._cleanup import CANCEL_LIMIT, warn_not_deleted
from beyond_sdk._deadline import Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._io_async import gather_results, run_block_exit
from beyond_sdk.errors import ConflictError, NotFoundError


async def delete_sandbox(
    core: AsyncCore, id: str, if_version: int | None, deadline: Deadline
) -> None:
    operation = operations.sandboxes_delete(id, if_match=if_match(if_version))
    for attempt in range(3):
        try:
            await core.http.send(operation, deadline=deadline)
        except NotFoundError:
            return
        except ConflictError:
            # Its status changed under the delete: the API says to send it again.
            if attempt == 2:
                raise
        else:
            return


async def delete_at_block_exit(
    core: AsyncCore, sandboxes: Sequence[AsyncHandle], block: BaseException | None
) -> None:
    """The delete at the end of a block, which ``block`` ended.

    No time limit or interruption, Ctrl-C included, cuts it off: it has ``CANCEL_LIMIT``, and
    what is left is a ``BeyondCleanupWarning``.
    """
    left = {sandbox.id: sandbox for sandbox in sandboxes}
    failed: builtins.list[Exception] = []
    deadline = Deadline(CANCEL_LIMIT)

    async def remove(sandbox: AsyncHandle) -> None:
        await delete_sandbox(core, sandbox.id, None, deadline)
        del left[sandbox.id]

    async def work() -> None:
        results = await gather_results(
            [partial(remove, sandbox) for sandbox in list(left.values())]
        )
        failed[:] = [result for result in results if result is not None]

    try:
        held = await run_block_exit(work)
    finally:
        if left:
            warn_not_deleted(core.call_name, list(left))
    if held is not None:
        raise held
    # An interrupt that ended the block is what the caller gets.
    if failed and (block is None or isinstance(block, Exception)):
        raise failed[0]
