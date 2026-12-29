"""Starting a sandbox, for ``create``."""

from __future__ import annotations

from collections.abc import Callable
from functools import partial
from typing import TypeVar

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.polling import poll_while
from beyond_sdk._async.sandbox_handle import AsyncHandle, read_detail
from beyond_sdk._async.sealing import check_references, retry_on_key_change, seal_for_key
from beyond_sdk._async.unfinished import (
    CancelCleanup,
    CreatedSandbox,
    run_with_deadline,
    send_repeatable,
)
from beyond_sdk._call_names import CallNames
from beyond_sdk._deadline import Deadline, Progress, RepeatableRequest
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SandboxDetail, SandboxesCreateBody
from beyond_sdk._models.times import Duration
from beyond_sdk._sealing.env_vars import Plan, PlannedFrom, PlannedSetting
from beyond_sdk._sealing.seal import first_generation
from beyond_sdk.errors import NotFoundError, StartFailedError

H = TypeVar("H", bound=AsyncHandle)


def _uses_env_group(plan: Plan) -> bool:
    """Whether a variable is taken from a shared group, or built from one."""
    return any(
        isinstance(planned, PlannedFrom)
        or (
            isinstance(planned, PlannedSetting)
            and any(r.startswith("groups.") for r in planned.refs)
        )
        for planned in plan.values()
    )


async def _resolve_app(
    core: AsyncCore, plan: Plan | None, app_id: str | None, deadline: Deadline
) -> str | None:
    """The project that a create names, once the variables' references are found good."""
    if plan is None:
        return app_id
    # The API looks a group up only in a project the create names.
    if app_id is None and _uses_env_group(plan):
        app_id = await core.default_app(deadline)
    await check_references(
        core, plan, app_id=app_id, secret_named=lambda _: False, deadline=deadline
    )
    return app_id


def _reject_deleted(sandbox: AsyncHandle) -> None:
    """Only a repeated key can answer a create with a sandbox that is already going away."""
    if sandbox.state.status in ("draining", "deleting", "deleted"):
        gone = StartFailedError(
            f"That idempotency_key made sandbox {sandbox.id}, which has since been deleted.",
            sandbox_id=sandbox.id,
        )
        gone.hint = "Create again with a new idempotency_key."
        raise gone


def _explain_missing_source(
    error: NotFoundError, call_name: CallNames, template: str | None, snapshot_id: str | None
) -> None:
    """The API says what was not found, not where to look for it."""
    if "snapshot" not in str(error):
        return
    if template is not None:
        better = NotFoundError(
            f'No template "{template}" with a ready build was found.',
            status=error.status,
            request_id=error.request_id,
        )
        better.hint = call_name(
            "Check the name with Template.list(search=...) and app_id; a build of it must be ready."
        )
        raise better from error
    if snapshot_id is not None:
        error.hint = call_name(
            "Find the snapshot with Snapshot.list(): a deleted or expired one stays gone."
        )


async def _wait_for_connections(
    sandbox: AsyncHandle, ids: list[str], progress: Progress, deadline: Deadline
) -> None:
    """Installation changes independently of the sandbox version."""
    # Match the spelling returned by detail without changing a keyed request.
    canonical = [value.lower().lstrip("0") for value in ids]

    def waiting() -> bool:
        state = sandbox.state
        entries = state.outbound.brokered if state.outbound is not None else ()
        pending = None
        for connection_id in canonical:
            entry = next(
                (
                    item
                    for item in entries
                    if item.source == "connection" and item.connection_id == connection_id
                ),
                None,
            )
            status = entry.status if entry is not None else None
            if status in ("refused", "unavailable") or state.status not in ("active", "degraded"):
                reason = (entry.reason if entry is not None else None) or status or state.status
                message = (
                    f"Connection {connection_id} did not become ready on sandbox "
                    f"{sandbox.id} ({reason})."
                )
                error = StartFailedError(
                    message, sandbox_id=sandbox.id, connection_id=connection_id
                )
                error.hint = (
                    "Check the connection and its cloud trust policy before creating again."
                )
                raise error
            if status != "ready" and pending is None:
                pending = connection_id
        progress.connection_id = pending
        return pending is not None

    await poll_while(deadline, waiting, partial(sandbox._read, deadline))


async def start_sandbox(
    core: AsyncCore,
    plan: Plan | None,
    body: SandboxesCreateBody,
    repeatable: RepeatableRequest,
    *,
    wait_timeout: Duration | None,
    handle: Callable[[SandboxDetail], H],
) -> H:
    """Creates it and waits until it runs. ``handle`` makes the handle the caller gets."""
    key, named = repeatable.idempotency_key, body.name
    progress = Progress(core.call_name)  # until the API answers, only the name is known
    deadline = Deadline.for_wait(wait_timeout)

    def created_by(answer: SandboxDetail) -> tuple[CreatedSandbox, ...]:
        return (handle(answer)._for_cleanup(),)

    cancel = CancelCleanup(core, repeatable, created_by)

    async def work() -> H:
        app = await _resolve_app(core, plan, body.app_id, deadline)

        async def attempt() -> SandboxDetail:
            sealed = (
                None
                if plan is None
                else await seal_for_key(core, key, plan, first_generation, deadline)
            )
            operation = operations.sandboxes_create(
                msgspec.structs.replace(body, app_id=app, env_vars=sealed),
                idempotency_key=key,
            )
            send = partial(read_detail, core, operation)
            return await send_repeatable(
                progress, repeatable, deadline, partial(cancel.send, send, deadline)
            )

        try:
            detail = await retry_on_key_change(core, attempt)
        except NotFoundError as error:
            _explain_missing_source(error, core.call_name, body.template, body.snapshot_id)
            raise
        progress.sandbox_ids = (detail.id,)
        progress.created = True
        sandbox = handle(detail)
        cancel.record(detail)
        _reject_deleted(sandbox)
        # The first command then has its token already.
        sandbox._prefetch_token()
        try:
            await sandbox._wait_until_started(deadline)
            if body.connection_ids:
                try:
                    await _wait_for_connections(sandbox, body.connection_ids, progress, deadline)
                except Exception:
                    await cancel.discard_new(progress)
                    raise
        except BaseException:
            sandbox._forget_token()
            raise
        return sandbox

    return await run_with_deadline(f"start of sandbox {named}", progress, deadline, work, cancel)
