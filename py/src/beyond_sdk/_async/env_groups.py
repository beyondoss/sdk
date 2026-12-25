"""Variables shared across a project."""

from __future__ import annotations

from collections.abc import Mapping
from contextlib import suppress
from functools import partial
from typing import Protocol, Self, TypeVar

import msgspec

from .._env_rules import (
    EnvEntry,
    EnvGroup,
    EnvGroupSummary,
    EnvVar,
    EnvVars,
    Plan,
    check_name,
    env_group,
    is_secret,
    next_generation,
    plan_vars,
)
from .._generated import platform as operations
from .._generated.platform import SealedEnvVar
from .._made import SdkMade
from .._waiting import FOREVER
from ..errors import GenerationConflictError, NotFoundError
from .core import AsyncCore
from .sealing import check_references, seal, with_current_key

T = TypeVar("T")
T_co = TypeVar("T_co", covariant=True)


class _Send(Protocol[T_co]):
    async def __call__(self, sealed: dict[str, SealedEnvVar], /) -> T_co: ...


class AsyncEnvGroups(SdkMade):
    """Variables shared across a project: ``app_id``, or the workspace's default project.
    Every value is encrypted on your machine and can never be read back.
    """

    _core: AsyncCore

    @classmethod
    def __from_sdk__(cls, core: AsyncCore) -> Self:
        made = cls.__new__(cls)
        made._core = core
        return made

    async def _project(self, app_id: str | None) -> str:
        return await self._core.default_app() if app_id is None else app_id

    async def _get(self, app_id: str, name: str) -> EnvGroup:
        found = await self._core.http.send(operations.env_groups_get(app_id, name))
        return env_group(msgspec.to_builtins(found))

    async def list(self, *, app_id: str | None = None) -> tuple[EnvGroupSummary, ...]:
        project = await self._project(app_id)
        found = await self._core.http.send(operations.env_groups_list(project))
        return tuple(EnvGroupSummary(g.id, g.app_id, g.name) for g in found)

    async def get(self, name: str, *, app_id: str | None = None) -> EnvGroup:
        """The group and what it holds, without values."""
        return await self._get(await self._project(app_id), name)

    async def replace(
        self, name: str, variables: EnvVars, *, app_id: str | None = None
    ) -> EnvGroup:
        """Create, or replace every variable: names you leave out are removed."""
        try:
            plan = plan_vars(variables)
        finally:
            del variables
        project = await self._project(app_id)

        async def send(sealed: dict[str, SealedEnvVar]) -> operations.EnvGroupDetail:
            body = operations.EnvGroupsPutBody(vars=sealed)
            operation = operations.env_groups_put(project, name, body)
            return await self._core.http.send(operation, once=True)

        return env_group(msgspec.to_builtins(await self._write(project, name, plan, send)))

    async def set_all(
        self, name: str, variables: EnvVars, *, app_id: str | None = None
    ) -> EnvGroup:
        """Change these variables and keep the rest."""
        try:
            plan = plan_vars(variables)
        finally:
            del variables
        project = await self._project(app_id)

        async def send(sealed: dict[str, SealedEnvVar]) -> operations.EnvGroupDetail:
            body = operations.EnvGroupsMergeBody(vars=sealed)
            operation = operations.env_groups_merge(project, name, body)
            return await self._core.http.send(operation, once=True)

        return env_group(msgspec.to_builtins(await self._write(project, name, plan, send)))

    async def set(
        self, name: str, key: str, variable: EnvVar, *, app_id: str | None = None
    ) -> None:
        """Change one variable."""
        try:
            check_name(key)
            plan = plan_vars({key: variable})
        finally:
            del variable
        project = await self._project(app_id)

        async def send(sealed: dict[str, SealedEnvVar]) -> None:
            body = operations.EnvGroupsSetVarBody(value=sealed[key])
            operation = operations.env_groups_set_var(project, name, key, body)
            await self._core.http.send(operation, once=True)

        try:
            await self._write(project, name, plan, send)
        except GenerationConflictError as error:
            error.key = key
            raise

    async def _write(self, app_id: str, name: str, plan: Plan, send: _Send[T]) -> T:
        """One write, each entry sealed one past what is stored."""
        current: Mapping[str, EnvEntry] = {}
        # A group that does not exist yet holds nothing.
        with suppress(NotFoundError):
            current = (await self._get(app_id, name)).vars
        await check_references(
            self._core,
            plan,
            app_id=app_id,
            secret_named=partial(is_secret, current),
            deadline=FOREVER,
        )

        async def attempt() -> T:
            generation_of = partial(next_generation, current)
            return await send(await seal(self._core, plan, generation_of, FOREVER))

        return await with_current_key(self._core, attempt)

    async def unset(self, name: str, key: str, *, app_id: str | None = None) -> None:
        """Remove one variable."""
        check_name(key)
        project = await self._project(app_id)
        await self._core.http.send(operations.env_groups_delete_var(project, name, key))

    async def delete(self, name: str, *, app_id: str | None = None) -> None:
        """Delete the group. Refused while a sandbox uses it."""
        project = await self._project(app_id)
        await self._core.http.send(operations.env_groups_delete(project, name))
