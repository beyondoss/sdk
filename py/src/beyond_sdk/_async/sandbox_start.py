"""Starting a sandbox, for ``create``."""

from __future__ import annotations

from collections.abc import Callable
from functools import partial
from typing import TypeVar

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.polling import poll, read_until_answered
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
    sandbox: AsyncHandle,
    ids: list[str] | None,
    cancel: CancelCleanup[SandboxDetail],
    progress: Progress,
    deadline: Deadline,
) -> None:
    """Keep the accepted requirements on every read, including a replay after unlink."""
    # Preserve keyed request bytes. A timeout before the first answer can only
    # name a specific connection when the create requested just one.
    only = ids[0].lower().lstrip("0") if ids is not None and len(ids) == 1 else None
    progress.connection_id = only

    async def done() -> bool:
        detail = await read_until_answered(deadline, partial(sandbox._read, deadline, wait="ready"))
        state = sandbox.state
        readiness = detail.readiness
        status = readiness.status if readiness is not None else "unknown"
        connection_id = readiness.connection_id if readiness is not None else None
        if status == "pending":
            progress.connection_id = connection_id or only
            return False
        if status == "ready" and state.status in ("active", "degraded"):
            return True
        if status == "inactive":
            # Keep the normal startup error for a failed or departing sandbox.
            await sandbox._wait_until_started(deadline)
            message = (
                f"Sandbox {sandbox.id} is {state.status}. Check its status before trying again."
            )
            raise StartFailedError(message, sandbox_id=sandbox.id)
        # A missing answer or inventory is not an installation failure.
        if (
            connection_id is not None
            and status in ("refused", "unavailable", "expired")
            and not deadline.passed
        ):
            await cancel.discard_new(progress)
        subject = f"Connection {connection_id}" if connection_id else "Required access"
        error = StartFailedError(
            f"{subject} did not become ready on sandbox {sandbox.id} ({status}).",
            sandbox_id=sandbox.id,
            connection_id=connection_id,
        )
        error.hint = (
            "Check the required connections and create again with a new idempotency_key."
            if status in ("withdrawn", "unknown")
            else "Check the sandbox and its cloud trust policy before creating again."
        )
        raise error

    await poll(deadline, done)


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
            if not body.connection_ids and not body.connections:
                await sandbox._wait_until_started(deadline)
            else:
                await _wait_for_connections(
                    sandbox, body.connection_ids, cancel, progress, deadline
                )
        except BaseException:
            sandbox._forget_token()
            raise
        return sandbox

    return await run_with_deadline(f"start of sandbox {named}", progress, deadline, work, cancel)
