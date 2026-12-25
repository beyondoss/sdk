"""Turns checked variables into what the API takes: sealed here, never in clear."""

from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.polling import AsyncCall
from beyond_sdk._deadline import Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SealedEnvVar
from beyond_sdk._sealing.env_vars import Plan
from beyond_sdk._sealing.seal import (
    GenerationOf,
    WireVar,
    groups_referenced,
    plan_digest,
    refuse_secret_refs,
    seal_plan,
    seals_something,
)
from beyond_sdk.errors import KeyChangedError, NotFoundError

T = TypeVar("T")

#: How many idempotency keys keep their sealed bytes.
_REMEMBERED = 64


def _wire(sealed: dict[str, WireVar]) -> dict[str, SealedEnvVar]:
    return {name: msgspec.convert(entry, SealedEnvVar) for name, entry in sealed.items()}


async def seal(
    core: AsyncCore,
    plan: Plan,
    generation_of: GenerationOf,
    deadline: Deadline,
    tenant_id: str | None = None,
) -> dict[str, SealedEnvVar]:
    """``plan`` sealed to the node key, for the workspace ``tenant_id`` when it is known."""
    key = await core.keys.get(deadline) if seals_something(plan) else None
    return _wire(seal_plan(plan, key, generation_of, tenant_id))


async def seal_for_key(
    core: AsyncCore,
    idempotency_key: str,
    plan: Plan,
    generation_of: GenerationOf,
    deadline: Deadline,
) -> dict[str, SealedEnvVar]:
    """``seal``, with the same bytes each time for one idempotency key and the same variables.

    So calling again with the key repeats the request instead of conflicting with it. Lasts as long
    as the client.

    Returns:
        The variables as the API takes them.
    """
    key = await core.keys.get(deadline) if seals_something(plan) else None
    digest = plan_digest(plan, key, generation_of)
    with core.sealed_lock.held:
        before = core.sealed.get(idempotency_key)
        if before is not None and before[0] == digest:
            return _wire(before[1])
        sealed = seal_plan(plan, key, generation_of)
        core.sealed[idempotency_key] = (digest, sealed)
        if len(core.sealed) > _REMEMBERED:
            del core.sealed[next(iter(core.sealed))]
    return _wire(sealed)


async def retry_on_key_change(core: AsyncCore, send: AsyncCall[T]) -> T:
    """Runs ``send``, and once more if the node key was replaced since it was fetched.

    The new key is checked like the first.

    Returns:
        What ``send`` returns.
    """
    try:
        return await send()
    except KeyChangedError:
        core.keys.forget()
        return await send()


async def _secrets_of(
    core: AsyncCore, app_id: str, group: str, deadline: Deadline
) -> frozenset[str]:
    try:
        answer = await core.http.send(operations.env_groups_get(app_id, group), deadline=deadline)
    except NotFoundError:
        # The API says so itself when the write names a group that is not there.
        return frozenset()
    return frozenset(name for name, meta in answer.vars.items() if meta.secret)


async def check_references(
    core: AsyncCore,
    plan: Plan,
    *,
    app_id: str | None,
    secret_named: Callable[[str], bool],
    deadline: Deadline,
) -> None:
    """A setting cannot be built from a secret: refused here for what can be seen."""
    groups = (
        None
        if app_id is None
        else {
            group: await _secrets_of(core, app_id, group, deadline)
            for group in groups_referenced(plan)
        }
    )
    refuse_secret_refs(plan, secret_named, groups)
