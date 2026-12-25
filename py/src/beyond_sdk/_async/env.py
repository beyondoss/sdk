"""A sandbox's variables."""

from __future__ import annotations

from functools import partial
from typing import Self

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.sealing import check_references, seal, with_current_key
from beyond_sdk._env_rules import (
    EnvChange,
    EnvList,
    EnvVar,
    EnvVars,
    Plan,
    SecretEntry,
    check_name,
    env_list,
    is_secret,
    next_generation,
    plan_vars,
)
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import (
    EnvVarsResult,
    SandboxesMergeEnvBody,
    SandboxesSetEnvBody,
)
from beyond_sdk._guards import forget_frames
from beyond_sdk._made import SdkMade
from beyond_sdk._waiting import FOREVER, Deadline
from beyond_sdk.errors import GenerationConflictError


async def list_env(core: AsyncCore, sandbox_id: str, deadline: Deadline = FOREVER) -> EnvList:
    answer = await core.http.send(operations.sandboxes_list_env(sandbox_id), deadline=deadline)
    return env_list(msgspec.to_builtins(answer))


def stored_secret(stored: EnvList, name: str) -> bool:
    """A secret the program still has: a revoked one can be set as something else."""
    return is_secret(stored.vars, name) and not stored.vars[name].revoked


def _change(plan: Plan, before: EnvList, answer: EnvVarsResult) -> EnvChange:
    """Which changes a running program sees: those to a secret it already had.

    Only such a secret keeps its placeholder. A new name, or a setting, is read at the next start.

    Returns:
        The change, as the caller is told of it.
    """
    after = env_list(msgspec.to_builtins(answer))
    live = tuple(
        name
        for name in plan
        if stored_secret(before, name) and isinstance(after.vars.get(name), SecretEntry)
    )
    return EnvChange(
        applies_now=live,
        applies_at_restart=tuple(name for name in plan if name not in live),
        warnings=after.warnings,
    )


class AsyncSandboxEnv(SdkMade):
    """A sandbox's settings and secrets, as ``sandbox.env``.

    Values are encrypted on this machine and can never be read back. The SDK works out the version
    numbers that guard each change.
    """

    _core: AsyncCore
    _id: str
    _app_id: str
    _tenant_id: str

    @classmethod
    def _from_sdk(cls, core: AsyncCore, sandbox_id: str, *, app_id: str, tenant_id: str) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._id = sandbox_id
        made._app_id = app_id
        made._tenant_id = tenant_id
        return made

    async def list(self) -> EnvList:
        """Read what is stored.

        Returns:
            The names, their hosts and version numbers, never a value.
        """
        return await list_env(self._core, self._id)

    async def set(self, name: str, variable: EnvVar) -> EnvChange:
        """Set one variable.

        A secret that the program already had applies to the running program shortly,
        with no restart. Anything else applies at the next ``restart()``.

        Args:
            name: The variable's name.
            variable: ``{"value": v, "allowed_hosts": [...]}`` for a secret,
                ``{"value": v, "secret": False}`` for a setting, or ``{"from": "groups.NAME.KEY"}``.

        Returns:
            Which names apply now and which at a restart, with any warnings.

        Raises:
            InvalidEnvVarError: A rule for variables is broken; ``reason`` says which.
            WouldExposeError: A stored secret cannot be set again as a setting. ``delete`` it first.
            GenerationConflictError: Someone else changed it first. Read it, then set it again.
        """
        try:
            check_name(name)
            plan = plan_vars({name: variable})
        except BaseException as error:
            forget_frames(error)  # theirs held the values
            raise
        finally:
            del variable
        return await self._write(plan, name)

    async def set_all(self, variables: EnvVars) -> EnvChange:
        """Set several variables and keep the rest: all of them, or none.

        Args:
            variables: Variables by name, each as for ``set``.

        Returns:
            Which names apply now and which at a restart, with any warnings.

        Raises:
            InvalidEnvVarError: A rule for variables is broken; ``key`` and ``reason`` say which.
            WouldExposeError: A stored secret cannot be set again as a setting. ``delete`` it first.
            GenerationConflictError: Someone else changed one of them first.
        """
        try:
            plan = plan_vars(variables)
        except BaseException as error:
            forget_frames(error)  # theirs held the values
            raise
        finally:
            del variables
        return await self._write(plan, None)

    async def delete(self, name: str) -> None:
        """Remove a variable. A name that is not there is not an error.

        Args:
            name: The variable's name.
        """
        check_name(name)
        await self._core.http.send(operations.sandboxes_delete_env(self._id, name))

    async def _send(
        self, plan: Plan, single: str | None, current: EnvList, following: int | None
    ) -> EnvVarsResult:
        def generation_of(name: str) -> int:
            return next_generation(current.vars, name) if following is None else following

        sealed = await seal(self._core, plan, generation_of, FOREVER, self._tenant_id)
        operation = (
            operations.sandboxes_merge_env(self._id, SandboxesMergeEnvBody(vars=sealed))
            if single is None
            else operations.sandboxes_set_env(
                self._id, single, SandboxesSetEnvBody(value=sealed[single])
            )
        )
        return await self._core.http.send(operation, once=True)

    async def _write(self, plan: Plan, single: str | None) -> EnvChange:
        """One write of ``plan``, each sealed one past what is stored."""
        current = await list_env(self._core, self._id)
        await check_references(
            self._core,
            plan,
            app_id=self._app_id,
            secret_named=partial(stored_secret, current),
            deadline=FOREVER,
        )
        try:
            answer = await with_current_key(
                self._core, partial(self._send, plan, single, current, None)
            )
        except GenerationConflictError as error:
            if single is None:
                raise
            # A deleted name is not listed, yet keeps its generation: the API says which comes
            # next. A name that is listed now was written by someone else.
            error.key = single
            following = error.next_generation
            if following is None or single in current.vars:
                raise
            current = await list_env(self._core, self._id)
            if single in current.vars:
                raise
            try:
                answer = await self._send(plan, single, current, following)
            except GenerationConflictError as later:
                later.key = single
                raise
        return _change(plan, current, answer)
