"""A sandbox's variables."""

from __future__ import annotations

from functools import partial
from typing import Self

import msgspec

from .._env_rules import (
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
from .._generated import platform as operations
from .._generated.platform import (
    EnvVarsResult,
    SandboxesMergeEnvBody,
    SandboxesSetEnvBody,
)
from .._made import SdkMade
from .._waiting import FOREVER, Deadline
from ..errors import GenerationConflictError
from .core import AsyncCore
from .sealing import check_references, seal, with_current_key


async def list_env(core: AsyncCore, sandbox_id: str, deadline: Deadline = FOREVER) -> EnvList:
    answer = await core.http.send(operations.sandboxes_list_env(sandbox_id), deadline=deadline)
    return env_list(msgspec.to_builtins(answer))


def stored_secret(stored: EnvList, name: str) -> bool:
    """A secret the program still has: a revoked one can be set as something else."""
    return is_secret(stored.vars, name) and not stored.vars[name].revoked


def _change(plan: Plan, before: EnvList, answer: EnvVarsResult) -> EnvChange:
    """Only a secret the program already had keeps its placeholder, so only that applies to a
    running program: a new name, or a setting, is read at the next start.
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
    """A sandbox's variables. The SDK works out version numbers; if someone else changed a key
    first you get ``GenerationConflictError``. A secret can't be re-sent as a setting
    (``WouldExposeError``): delete it first.
    """

    _core: AsyncCore
    _id: str
    _app_id: str
    _tenant_id: str

    @classmethod
    def __from_sdk__(cls, core: AsyncCore, sandbox_id: str, *, app_id: str, tenant_id: str) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._id = sandbox_id
        made._app_id = app_id
        made._tenant_id = tenant_id
        return made

    async def list(self) -> EnvList:
        """What is stored: names, hosts and version numbers, never a value."""
        return await list_env(self._core, self._id)

    async def set(self, name: str, variable: EnvVar) -> EnvChange:
        """Sets one variable, encrypted on this machine."""
        try:
            check_name(name)
            plan = plan_vars({name: variable})
        finally:
            del variable
        return await self._write(plan, name)

    async def set_all(self, variables: EnvVars) -> EnvChange:
        """Sets several variables and keeps the rest. All or none."""
        try:
            plan = plan_vars(variables)
        finally:
            del variables
        return await self._write(plan, None)

    async def delete(self, name: str) -> None:
        """Removes a variable. A missing name is not an error."""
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
