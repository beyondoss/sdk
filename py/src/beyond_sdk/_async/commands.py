"""``exec``, ``shell`` and ``stream``: one request each, never sent twice."""

from __future__ import annotations

import contextlib
from collections.abc import AsyncGenerator, AsyncIterator
from typing import Self

import beyond_execd as execd

from beyond_sdk._async.guest import AsyncGuest
from beyond_sdk._command_checks import Command, finished, timed_out
from beyond_sdk._engine_errors import command_error
from beyond_sdk._models.commands import ExecResult


async def run_command(
    guest: AsyncGuest, command: Command, stdin: str | bytes | None, *, check: bool
) -> ExecResult:
    """Sends a checked command and waits for what it did."""
    try:
        ran = await guest.engine.exec(
            command.argv,
            cwd=command.cwd,
            env=command.env,
            stdin=stdin,
            timeout=command.timeout,
        )
    except execd.ExecdError as error:
        raise command_error(error, guest.error_context(), command.program) from error
    finally:
        stdin = None  # not in a traceback's locals
    return finished(command, ran, check=check)


class AsyncFrames:
    """The frames of a running command. One over its time limit ends in the error."""

    def __init__(
        self, source: AsyncIterator[execd.Frame], guest: AsyncGuest, command: Command
    ) -> None:
        self._source = source
        self._guest = guest
        self._command = command
        self._over = False
        self._oom_killed: bool | None = None

    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> execd.Frame:
        if self._over:
            raise timed_out(self._command, oom_killed=self._oom_killed)
        try:
            frame = await anext(self._source)
        except execd.ExecdError as error:
            raise command_error(
                error, self._guest.error_context(), self._command.program
            ) from error
        if isinstance(frame, execd.TimedOut) and self._command.timeout is not None:
            self._over, self._oom_killed = True, frame.oom_killed
        return frame


@contextlib.asynccontextmanager
async def streaming(
    guest: AsyncGuest, command: Command
) -> AsyncGenerator[AsyncIterator[execd.Frame], None]:
    """Runs a checked command for the block, giving its frames as they come."""
    try:
        async with guest.engine.stream(
            command.argv, cwd=command.cwd, env=command.env, timeout=command.timeout
        ) as source:
            yield AsyncFrames(source, guest, command)
    except execd.ExecdError as error:
        raise command_error(error, guest.error_context(), command.program) from error
