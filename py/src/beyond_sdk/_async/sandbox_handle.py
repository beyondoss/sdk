"""What the calls on one sandbox need of its handle, and how they read it.

A call in a ``sandbox_*`` module takes the handle it works on, so none imports ``sandbox``.
"""

from __future__ import annotations

from typing import Literal, Never, Protocol, TypeAlias

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.unfinished import CreatedSandbox
from beyond_sdk._deadline import Deadline
from beyond_sdk._generated.platform import Operation, SandboxDetail
from beyond_sdk._generated.platform import Sandbox as WireSandbox
from beyond_sdk._http.auth import redact_traffic_token
from beyond_sdk._literals import LifecycleOperation
from beyond_sdk._models.sandbox import SandboxState

SandboxAnswer: TypeAlias = WireSandbox | SandboxDetail
"""An answer about one sandbox."""


class AsyncHandle(Protocol):
    """The part of a sandbox's handle that starting and changing it use."""

    @property
    def id(self) -> str: ...

    @property
    def state(self) -> SandboxState: ...

    _core: AsyncCore

    async def _read(
        self, deadline: Deadline, *, wait: Literal["active", "ready"] | None = None
    ) -> SandboxDetail: ...

    def _prefetch_token(self) -> None: ...

    def _forget_token(self) -> None: ...

    async def _wait_until_started(
        self, deadline: Deadline, *, advice: str | None = None
    ) -> None: ...

    def _update_from(self, wire: SandboxAnswer) -> None: ...

    def _for_cleanup(self) -> CreatedSandbox: ...

    async def delete(self) -> None: ...


async def read_detail(
    core: AsyncCore, operation: Operation[SandboxDetail, Never], deadline: Deadline
) -> SandboxDetail:
    return redact_traffic_token(await core.http.send(operation, deadline=deadline))


def if_match(version: int | None) -> str | None:
    return None if version is None else f'"{version}"'


def new_failure(
    wire: SandboxAnswer, before: str | None, operations_: tuple[LifecycleOperation, ...]
) -> LifecycleOperation | None:
    """The operation of a failure the API recorded since ``before``."""
    failure = wire.last_failure
    if failure is None or failure.at == before:
        return None
    return next((each for each in operations_ if each == failure.operation), None)


def failed_at(wire: SandboxAnswer) -> str | None:
    return None if wire.last_failure is None else wire.last_failure.at
