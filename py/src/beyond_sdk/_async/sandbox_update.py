"""Changing a running sandbox, for ``update``."""

from __future__ import annotations

from collections.abc import Mapping
from functools import partial

from beyond_sdk._async.polling import poll, read_until_answered
from beyond_sdk._async.sandbox_handle import (
    AsyncHandle,
    SandboxAnswer,
    failed_at,
    if_match,
    new_failure,
    read_detail,
)
from beyond_sdk._async.unfinished import run_with_deadline
from beyond_sdk._checks import check_mapping
from beyond_sdk._deadline import Deadline, Progress
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SandboxesUpdateBody
from beyond_sdk._models.sandbox_options import Outbound, Ports, lifetime, outbound_policy, port_list
from beyond_sdk._models.times import Duration
from beyond_sdk.errors import (
    ActionRefusedError,
    ActionTimedOutError,
    ChangeNotAppliedError,
    NodeUnavailableError,
    OutboundNotAppliedError,
    PortsNotAppliedError,
    PublicTrafficNotAppliedError,
)


async def _apply(
    sandbox: AsyncHandle,
    body: SandboxesUpdateBody,
    *,
    saved: tuple[str, ...],
    if_version: int | None,
    deadline: Deadline,
    progress: Progress,
) -> None:
    limits = body.outbound is not None

    def unfinished(wire: SandboxAnswer) -> bool:
        return wire.pending_action == "resize" or (
            limits
            and wire.outbound is not None
            and wire.outbound.pending
            and wire.status in ("active", "degraded")
        )

    operation = operations.sandboxes_update(sandbox.id, body, if_match=if_match(if_version))
    try:
        accepted = await read_detail(sandbox._core, operation, deadline)
    except (
        PortsNotAppliedError,
        PublicTrafficNotAppliedError,
        OutboundNotAppliedError,
        NodeUnavailableError,
    ) as error:
        # A ``PATCH`` answered with one of these was saved.
        raise ChangeNotAppliedError(
            str(error), saved=saved, status=error.status, request_id=error.request_id
        ) from error
    sandbox._update_from(accepted)
    progress.change = "accepted"
    before = failed_at(accepted)
    if not unfinished(accepted):
        return

    async def done() -> bool:
        now = await read_until_answered(deadline, partial(sandbox._read, deadline))
        failed = new_failure(now, before, ("resize", "outbound_push"))
        if failed is not None and now.last_failure is not None:
            raise ActionRefusedError(now.last_failure.message, operation=failed)
        if now.action_timed_out is True:
            msg = f"The update of sandbox {sandbox.id} got no confirmation in time."
            raise ActionTimedOutError(
                msg,
                operation="outbound_push" if limits else "resize",
            )
        return not unfinished(now)

    await poll(deadline, done)


async def update_sandbox(
    sandbox: AsyncHandle,
    *,
    labels: Mapping[str, str | None] | None,
    vcpus: int | None,
    memory_mb: int | None,
    http_ports: Ports | None,
    public_traffic: bool | None,
    outbound: Outbound | None,
    ttl: Duration | None,
    idle_ttl: Duration | None,
    if_version: int | None,
) -> None:
    """Sends the change and returns once it is in force."""
    if labels is not None:
        check_mapping("labels", labels)
    body = SandboxesUpdateBody(
        labels=None if labels is None else dict(labels),
        vcpus=vcpus,
        memory_mb=memory_mb,
        http_ports=None if http_ports is None else port_list("http_ports", http_ports),
        public_traffic=public_traffic,
        outbound=None if outbound is None else outbound_policy(outbound),
        ttl_seconds=lifetime("ttl", ttl),
        idle_ttl_seconds=lifetime("idle_ttl", idle_ttl),
    )
    passed: dict[str, object] = {
        "labels": labels,
        "vcpus": vcpus,
        "memory_mb": memory_mb,
        "http_ports": http_ports,
        "public_traffic": public_traffic,
        "outbound": outbound,
        "ttl": ttl,
        "idle_ttl": idle_ttl,
    }
    saved = tuple(name for name, value in passed.items() if value is not None)
    deadline = Deadline.for_wait(None)
    progress = Progress(sandbox._core.call_name, sandbox_ids=(sandbox.id,))
    await run_with_deadline(
        f"update of sandbox {sandbox.id}",
        progress,
        deadline,
        partial(
            _apply,
            sandbox,
            body,
            saved=saved,
            if_version=if_version,
            deadline=deadline,
            progress=progress,
        ),
    )
