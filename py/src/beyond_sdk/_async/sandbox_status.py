"""Pausing, resuming and restarting a sandbox."""

from __future__ import annotations

import uuid
from functools import partial
from typing import Literal, TypeAlias

from beyond_sdk._async.polling import AsyncCall, poll, read_until_answered
from beyond_sdk._async.sandbox_handle import (
    AsyncHandle,
    SandboxAnswer,
    failed_at,
    if_match,
    new_failure,
)
from beyond_sdk._async.unfinished import run_with_deadline, send_repeatable
from beyond_sdk._deadline import Deadline, Progress, RepeatableRequest
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import Sandbox as WireSandbox
from beyond_sdk._models.times import Duration
from beyond_sdk.errors import ActionRefusedError, ActionTimedOutError, ConflictError

Transition: TypeAlias = Literal["pause", "resume", "restart"]


def _status_reached(operation: Transition, wire: SandboxAnswer) -> bool:
    """Whether a ``pause`` or ``resume`` has nothing left to do."""
    if wire.pending_action is not None:
        return False
    if operation == "pause":
        return wire.status == "paused"
    return operation == "resume" and wire.status in ("active", "degraded", "inactive")


def _sender(
    sandbox: AsyncHandle,
    operation: Transition,
    *,
    deadline: Deadline,
    progress: Progress,
    if_version: int | None,
    idempotency_key: str | None,
    acknowledge_case: str | None,
) -> AsyncCall[WireSandbox]:
    match = if_match(if_version)
    repeatable: RepeatableRequest | None = None
    if operation == "pause":
        request = operations.sandboxes_pause(sandbox.id, if_match=match)
    elif operation == "resume":
        request = operations.sandboxes_resume(
            sandbox.id, acknowledge_case=acknowledge_case, if_match=match
        )
    else:
        # One key for the call, however often it has to be sent.
        repeatable = RepeatableRequest(
            call="sandbox.restart",
            idempotency_key=str(uuid.uuid4()) if idempotency_key is None else idempotency_key,
            caller_chose_key=idempotency_key is not None,
        )
        request = operations.sandboxes_restart(
            sandbox.id, idempotency_key=repeatable.idempotency_key, if_match=match
        )

    async def send() -> WireSandbox:
        return await sandbox._core.http.send(request, deadline=deadline)

    if repeatable is None:
        return send
    return partial(send_repeatable, progress, repeatable, deadline, send)


async def _request(
    sandbox: AsyncHandle,
    operation: Transition,
    *,
    deadline: Deadline,
    progress: Progress,
    send: AsyncCall[WireSandbox],
) -> SandboxAnswer | None:
    """The API's answer to the change, or None when there is nothing to do.

    A pause or resume already on its way is this call's too: they are states. A restart is an
    event.

    Returns:
        What the API answered, or ``None``.
    """
    read = partial(sandbox._read, deadline)
    resent = False
    while True:
        try:
            return await send()
        except ConflictError:
            # Already there, or already on the way, is not a failure.
            now = await read_until_answered(deadline, read)
            if _status_reached(operation, now):
                return None
            if operation != "restart":
                if now.pending_action != operation:
                    raise
                return now
            if now.pending_action is None:
                # What refused it may have ended before the read: once more.
                if resent:
                    raise
                resent = True
                continue
            # A timed-out restart may be replaced: the API has just said no.
            if now.pending_action != "restart" or now.action_timed_out is True:
                raise
        resent = False
        progress.change = "waiting_to_send"

        async def ended() -> bool:
            now = await read_until_answered(deadline, read)
            return now.pending_action != "restart" or now.action_timed_out is True

        await poll(deadline, ended)


async def _apply(
    sandbox: AsyncHandle,
    operation: Transition,
    *,
    deadline: Deadline,
    progress: Progress,
    if_version: int | None,
    idempotency_key: str | None,
    acknowledge_case: str | None,
) -> None:
    send = _sender(
        sandbox,
        operation,
        deadline=deadline,
        progress=progress,
        if_version=if_version,
        idempotency_key=idempotency_key,
        acknowledge_case=acknowledge_case,
    )
    accepted = await _request(sandbox, operation, deadline=deadline, progress=progress, send=send)
    if accepted is None:
        return
    # Its answer came: what fails from here is the waiting.
    progress.lost = None
    progress.change = "accepted"
    before = failed_at(accepted)
    what = f"{operation} of sandbox {sandbox.id}"

    async def done() -> bool:
        now = await read_until_answered(deadline, partial(sandbox._read, deadline))
        # While it is pending, a ``last_failure`` of its own only says that the node is being
        # asked again. What it came to replaces that.
        if now.pending_action == operation and now.action_timed_out is not True:
            return False
        if new_failure(now, before, (operation,)) and now.last_failure is not None:
            raise ActionRefusedError(now.last_failure.message, operation=operation)
        if now.action_timed_out is True:
            msg = f"The {what} got no confirmation in time."
            raise ActionTimedOutError(msg, operation=operation)
        if operation == "restart":
            await sandbox._wait_until_started(deadline)
            return True
        if _status_reached(operation, now):
            return True
        if operation == "resume" and now.status == "failed":
            await sandbox._wait_until_started(deadline)
        msg = f"The {what} did not happen: the sandbox is {sandbox.state.status}."
        raise ActionRefusedError(
            msg,
            operation=operation,
        )

    await poll(deadline, done)


async def change_status(
    sandbox: AsyncHandle,
    operation: Transition,
    if_version: int | None,
    wait_timeout: Duration | None,
    *,
    idempotency_key: str | None = None,
    acknowledge_case: str | None = None,
) -> None:
    """Sends the change and returns once the sandbox is where it leads."""
    deadline = Deadline.for_wait(wait_timeout)
    progress = Progress(sandbox._core.call_name, sandbox_ids=(sandbox.id,))
    await run_with_deadline(
        f"{operation} of sandbox {sandbox.id}",
        progress,
        deadline,
        partial(
            _apply,
            sandbox,
            operation,
            deadline=deadline,
            progress=progress,
            if_version=if_version,
            idempotency_key=idempotency_key,
            acknowledge_case=acknowledge_case,
        ),
    )
