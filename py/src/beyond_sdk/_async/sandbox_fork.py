"""Copying a sandbox, for ``fork``."""

from __future__ import annotations

import uuid
from collections.abc import Callable, Sequence
from functools import partial
from typing import Never, TypeVar

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.env import list_env, stored_secret
from beyond_sdk._async.sandbox_handle import AsyncHandle
from beyond_sdk._async.sealing import check_references, retry_on_key_change, seal_for_key
from beyond_sdk._async.unfinished import (
    CancelCleanup,
    CreatedSandbox,
    run_with_deadline,
    send_repeatable,
)
from beyond_sdk._checks import as_sentence
from beyond_sdk._deadline import Deadline, Progress, RepeatableRequest
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import ForkResult, Operation, SandboxDetail, SandboxesForkBody
from beyond_sdk._generated.platform import Sandbox as WireSandbox
from beyond_sdk._http.auth import redact_traffic_token
from beyond_sdk._io_async import gather_results
from beyond_sdk._models.env import next_generation
from beyond_sdk._models.sandbox import FailedState
from beyond_sdk._models.times import Duration
from beyond_sdk._sealing.env_vars import Plan
from beyond_sdk._sealing.seal import first_generation
from beyond_sdk.errors import BeyondError, ForkFailedError, NotFoundError, StartFailedError

H = TypeVar("H", bound=AsyncHandle)


async def _read_fork(
    core: AsyncCore, operation: Operation[ForkResult, Never], deadline: Deadline
) -> ForkResult:
    answer = await core.http.send(operation, deadline=deadline)
    return msgspec.structs.replace(
        answer, sandboxes=[redact_traffic_token(c) for c in answer.sandboxes]
    )


async def _generation_lookup(
    sandbox: AsyncHandle, plan: Plan | None, deadline: Deadline
) -> Callable[[str], int]:
    """The generation that each variable of a fork is sealed for.

    The plan's references are checked against this sandbox's variables on the way.

    Returns:
        The generation, by the variable's name.
    """
    if plan is None:
        return first_generation
    stored = await list_env(sandbox._core, sandbox.id, deadline)
    await check_references(
        sandbox._core,
        plan,
        app_id=sandbox.state.app_id,
        secret_named=partial(stored_secret, stored),
        deadline=deadline,
    )
    # A child's variable replaces the source's, one generation on.
    return partial(next_generation, stored.vars)


async def _wait_for_all(
    sandbox: AsyncHandle, children: Sequence[H], snapshot_id: str, deadline: Deadline
) -> None:
    """Waits for every copy. One that will never run takes the others with it."""
    # No advice to keep a child: a failed fork deletes them.
    results = await gather_results(
        [partial(c._wait_until_started, deadline, advice="") for c in children]
    )
    for child, result in zip(children, results, strict=True):
        if isinstance(result, StartFailedError | NotFoundError):
            state = child.state
            otherwise = state.error_message if isinstance(state, FailedState) else str(result)
            await _delete_all_and_raise(
                sandbox, children, snapshot_id, failed=child.id, otherwise=otherwise, cause=result
            )
    for result in results:
        if result is not None:
            raise result


async def _delete_all_and_raise(
    sandbox: AsyncHandle,
    children: Sequence[H],
    snapshot_id: str,
    *,
    failed: str,
    otherwise: str,
    cause: BeyondError,
) -> Never:
    """A child will never run: deletes them all and says why."""
    # A failed copy is only told by its snapshot. Not finding out must not change what
    # happens to the children.
    reason = otherwise
    try:
        snapshot = await sandbox._core.http.send(operations.snapshots_get(snapshot_id))
        if snapshot.status == "failed" and snapshot.error_message is not None:
            reason = snapshot.error_message
    except BeyondError:
        pass
    results = await gather_results([child.delete for child in children])
    left = tuple(c.id for c, r in zip(children, results, strict=True) if r is not None)
    delete = sandbox._core.call_name("Sandbox.delete_by_id")
    remaining = (
        f" These could not be deleted: {', '.join(left)}. Delete each with {delete}(id)."
        if left
        else ""
    )
    message = f"The fork failed: {as_sentence(reason)}{remaining}"
    error = ForkFailedError(message, sandbox_id=failed)
    error.sandbox_ids = left
    raise error from cause


async def fork_sandbox(
    sandbox: AsyncHandle,
    plan: Plan | None,
    body: SandboxesForkBody,
    *,
    idempotency_key: str | None,
    wait_timeout: Duration | None,
    handle: Callable[[SandboxDetail | WireSandbox], H],
) -> tuple[H, ...]:
    """Forks ``sandbox`` and waits until every copy runs: all of them, or none."""
    core = sandbox._core
    key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
    repeatable = RepeatableRequest(
        call="sandbox.fork", idempotency_key=key, caller_chose_key=idempotency_key is not None
    )
    progress = Progress(core.call_name)
    deadline = Deadline.for_wait(wait_timeout)

    def created_by(answer: ForkResult) -> tuple[CreatedSandbox, ...]:
        return tuple(handle(child)._for_cleanup() for child in answer.sandboxes)

    cancel = CancelCleanup(core, repeatable, created_by)

    async def work() -> tuple[H, ...]:
        generation_of = await _generation_lookup(sandbox, plan, deadline)

        async def attempt() -> ForkResult:
            sealed = (
                None
                if plan is None
                else await seal_for_key(core, key, plan, generation_of, deadline)
            )
            operation = operations.sandboxes_fork(
                sandbox.id, msgspec.structs.replace(body, env_vars=sealed), idempotency_key=key
            )
            send = partial(_read_fork, core, operation)
            return await send_repeatable(
                progress, repeatable, deadline, partial(cancel.send, send, deadline)
            )

        answer = await retry_on_key_change(core, attempt)
        progress.sandbox_ids = tuple(child.id for child in answer.sandboxes)
        progress.snapshot_id = answer.snapshot_id
        progress.created = True
        children = tuple(handle(child) for child in answer.sandboxes)
        cancel.record(answer)
        await _wait_for_all(sandbox, children, answer.snapshot_id, deadline)
        if not children:
            msg = "The fork made no sandbox."
            raise ForkFailedError(msg, sandbox_id=sandbox.id)
        return children

    return await run_with_deadline(
        f"fork of sandbox {sandbox.id}", progress, deadline, work, cancel
    )
