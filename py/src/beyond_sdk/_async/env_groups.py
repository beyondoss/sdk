"""Variables shared across a project."""

from __future__ import annotations

from collections.abc import Mapping
from contextlib import suppress
from functools import partial
from typing import Protocol, Self, TypeVar

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.sealing import check_references, retry_on_key_change, seal
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._deadline import NO_DEADLINE
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SealedEnvVar
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.env import (
    EnvEntry,
    EnvGroup,
    EnvGroupSummary,
    GroupVar,
    env_group,
    is_secret,
    next_generation,
)
from beyond_sdk._sealing.env_vars import Plan, check_name, plan_vars
from beyond_sdk.errors import GenerationConflictError, NotFoundError

T = TypeVar("T")
T_co = TypeVar("T_co", covariant=True)


class _Send(Protocol[T_co]):
    async def __call__(self, sealed: dict[str, SealedEnvVar], /) -> T_co: ...


class AsyncEnvGroups(SDKHandle):
    """Variables shared across a project, as ``beyond.env_groups``.

    A sandbox of the project takes one with ``{"from": "groups.NAME.KEY"}`` in ``env_vars``. Every
    value is encrypted on this machine and can never be read back. Each method acts in the project
    ``app_id`` names, or in the workspace's default project.
    """

    _core: AsyncCore

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
        handle = cls.__new__(cls)
        handle._core = core
        return handle

    async def _project(self, app_id: str | None) -> str:
        return await self._core.default_app() if app_id is None else app_id

    async def _get(self, app_id: str, name: str) -> EnvGroup:
        found = await self._core.http.send(operations.env_groups_get(app_id, name))
        return env_group(msgspec.to_builtins(found))

    async def list(self, *, app_id: str | None = None) -> tuple[EnvGroupSummary, ...]:
        """List the project's groups.

        Args:
            app_id: The project. Left out, the workspace's default project.

        Returns:
            The ID and name of each group.
        """
        project = await self._project(app_id)
        found = await self._core.http.send(operations.env_groups_list(project))
        return tuple(EnvGroupSummary(g.id, g.app_id, g.name) for g in found)

    async def get(self, name: str, *, app_id: str | None = None) -> EnvGroup:
        """Read a group and what it holds, without values.

        Args:
            name: The group's name.
            app_id: Its project. Left out, the workspace's default project.

        Returns:
            The group.

        Raises:
            NotFoundError: The project has no such group.
        """
        return await self._get(await self._project(app_id), name)

    async def replace(
        self, name: str, variables: Mapping[str, GroupVar], *, app_id: str | None = None
    ) -> EnvGroup:
        """Make a group, or replace all it holds.

        Names that you leave out are removed. A removed secret stays listed in ``vars`` as
        ``revoked``.

        Args:
            name: The group's name.
            variables: Every variable it is to hold, by name, each as for ``sandbox.env.set``.
            app_id: Its project. Left out, the workspace's default project.

        Returns:
            The group as it now is.

        Raises:
            InvalidEnvVarError: A rule for variables is broken; ``key`` and ``reason`` say which.
            GenerationConflictError: Someone else changed it first.
        """
        try:
            plan = plan_vars(variables)
        except BaseException as error:
            drop_tracebacks(error)  # theirs held the values
            raise
        finally:
            del variables
        project = await self._project(app_id)

        async def send(sealed: dict[str, SealedEnvVar]) -> operations.EnvGroupDetail:
            body = operations.EnvGroupsPutBody(vars=sealed)
            operation = operations.env_groups_put(project, name, body)
            return await self._core.http.send(operation, once=True)

        return env_group(msgspec.to_builtins(await self._write(project, name, plan, send)))

    async def set_all(
        self, name: str, variables: Mapping[str, GroupVar], *, app_id: str | None = None
    ) -> EnvGroup:
        """Change several variables of a group and keep the rest.

        Args:
            name: An existing group. Call ``replace`` to create one.
            variables: The variables to set, by name, each as for ``sandbox.env.set``.
            app_id: Its project. Left out, the workspace's default project.

        Returns:
            The group as it now is.

        Raises:
            InvalidEnvVarError: A rule for variables is broken; ``key`` and ``reason`` say which.
            GenerationConflictError: Someone else changed one of them first.
        """
        try:
            plan = plan_vars(variables)
        except BaseException as error:
            drop_tracebacks(error)  # theirs held the values
            raise
        finally:
            del variables
        project = await self._project(app_id)

        async def send(sealed: dict[str, SealedEnvVar]) -> operations.EnvGroupDetail:
            body = operations.EnvGroupsMergeBody(vars=sealed)
            operation = operations.env_groups_merge(project, name, body)
            return await self._core.http.send(operation, once=True)

        return env_group(msgspec.to_builtins(await self._write(project, name, plan, send)))

    async def set(
        self, name: str, *, key: str, variable: GroupVar, app_id: str | None = None
    ) -> None:
        """Change one variable of a group.

        Args:
            name: An existing group. Call ``replace`` to create one.
            key: The variable's name.
            variable: The variable, as for ``sandbox.env.set``.
            app_id: The group's project. Left out, the workspace's default project.

        Raises:
            InvalidEnvVarError: A rule for variables is broken; ``reason`` says which.
            GenerationConflictError: Someone else changed it first.
        """
        try:
            check_name(key)
            plan = plan_vars({key: variable})
        except BaseException as error:
            drop_tracebacks(error)  # theirs held the values
            raise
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
            deadline=NO_DEADLINE,
        )

        async def attempt() -> T:
            generation_of = partial(next_generation, current)
            return await send(await seal(self._core, plan, generation_of, NO_DEADLINE))

        return await retry_on_key_change(self._core, attempt)

    async def unset(self, name: str, *, key: str, app_id: str | None = None) -> None:
        """Remove one variable from a group.

        Args:
            name: The group's name.
            key: The variable's name.
            app_id: The group's project. Left out, the workspace's default project.
        """
        check_name(key)
        project = await self._project(app_id)
        await self._core.http.send(operations.env_groups_delete_var(project, name, key))

    async def delete(self, name: str, *, app_id: str | None = None) -> None:
        """Delete a group and its variables.

        Args:
            name: The group's name.
            app_id: Its project. Left out, the workspace's default project.

        Raises:
            ConflictError: A sandbox still uses it.
        """
        project = await self._project(app_id)
        await self._core.http.send(operations.env_groups_delete(project, name))
