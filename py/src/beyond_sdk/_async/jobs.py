"""``sandbox.jobs``: the engine's jobs of one scope, with our errors and checks."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Literal, Self, overload

import beyond_execd as execd
from beyond_execd import JobList, PtySize, Survivor

from beyond_sdk._async.guest import AsyncGuest
from beyond_sdk._async.job import AsyncPipedJob, AsyncPtyJob, job_handle
from beyond_sdk._async.job_start import StartOptions, start_job
from beyond_sdk._checks import Strings, reject
from beyond_sdk._command_checks import check_flag, checked_command
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.times import Duration, duration


class AsyncJobs(SDKHandle):
    """The sandbox's jobs of one scope, as ``sandbox.jobs``.

    A job is a command the sandbox keeps: it runs until it ends or is stopped, whichever program
    started it, and its output is read from any point. A restart of the sandbox stops running jobs
    and keeps the list.
    """

    _guest: AsyncGuest
    _jobs: execd.AsyncJobs

    @classmethod
    def _from_sdk(cls, guest: AsyncGuest, jobs: execd.AsyncJobs) -> Self:
        made = cls.__new__(cls)
        made._guest = guest
        made._jobs = jobs
        return made

    def __repr__(self) -> str:
        return f"{type(self).__name__}(scope={self.scope_name!r})"

    @property
    def scope_name(self) -> str:
        """The scope: ``"default"`` unless ``scope`` chose another."""
        return self._jobs.name

    def scope(self, name: str) -> AsyncJobs:
        """Take the jobs of another scope, which keeps them apart from the default one.

        It protects nothing: whoever can run commands can use every scope.

        Args:
            name: The scope's name.

        Returns:
            The same calls over that scope.
        """
        with self._guest.translating_now():
            return AsyncJobs._from_sdk(self._guest, self._jobs.scope(name))

    @overload
    async def start(
        self,
        command: Strings,
        *,
        pty: PtySize,
        id: str | None = None,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        stdin: Literal[True] | None = None,
        hold: bool = False,
        name: str | None = None,
        label: str | None = None,
        idempotency_key: str | None = None,
        retain_bytes: int | None = None,
        heartbeat: Duration | None = None,
    ) -> AsyncPtyJob: ...

    @overload
    async def start(
        self,
        command: Strings,
        *,
        pty: None = None,
        id: str | None = None,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        stdin: bool | None = None,
        hold: bool = False,
        name: str | None = None,
        label: str | None = None,
        idempotency_key: str | None = None,
        retain_bytes: int | None = None,
        heartbeat: Duration | None = None,
    ) -> AsyncPipedJob: ...

    async def start(
        self,
        command: Strings,
        *,
        pty: PtySize | None = None,
        id: str | None = None,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        stdin: bool | None = None,
        hold: bool = False,
        name: str | None = None,
        label: str | None = None,
        idempotency_key: str | None = None,
        retain_bytes: int | None = None,
        heartbeat: Duration | None = None,
    ) -> AsyncPipedJob | AsyncPtyJob:
        """Start a job. It outlives your program and its connection, unless ``hold`` is set.

        With ``asyncio``, cancelling the task stops the job that was starting.

        Ctrl-C while it starts stops the job too. With your own ``idempotency_key`` nothing is
        stopped, since an earlier call may have started the job.

        Args:
            command: The program and its arguments, such as ``["npm", "run", "dev"]``.
            pty: Run it on a terminal of this size. Left out, on pipes.
            id: The job's ID. Left out, a random one.
            cwd: The directory to run in. Left out, the sandbox's working directory.
            env: Plain variables for this job only, which it can read. Left out, none are added.
            stdin: Keep its stdin open. Left out, closed; a terminal's is always open.
            hold: It lives while this handle's connection does, until ``keep``. Left out, it
                outlives the handle.
            name: What its output goes by in the logs. Left out, the ID.
            label: A label of yours. Left out, none.
            idempotency_key: Give your own, so that a second run of your program gets the same job.
                Left out, a random one.
            retain_bytes: How much of its output the sandbox keeps. Left out, its default.
            heartbeat: How often a held job's connection says it is there, in seconds. Left out,
                the sandbox's default.

        Returns:
            A ``PtyJob`` with ``pty``, else a ``PipedJob``.

        Raises:
            JobExistsError: The ID is taken.
            KeyConflictError: The key was used for another command or ID.
            SpawnFailedError: The program could not be started.
            OutcomeUnknownError: No answer says whether it started: ``job_id`` names it.

        Example:
            ```python
            server = await sandbox.jobs.start(["npm", "run", "dev"], cwd="/workspace")
            ```
        """
        try:
            checked = checked_command(command, cwd, env, None)
        finally:
            env = None  # not in a traceback's locals
        check_flag("hold", hold)
        if pty is not None and stdin not in (None, True):
            reject("A job on a terminal always has its stdin open: leave stdin out.")
        beat = None if heartbeat is None else duration("heartbeat", heartbeat)
        options = StartOptions(
            pty=pty,
            id=id,
            name=name,
            label=label,
            stdin=stdin,
            hold=hold,
            idempotency_key=idempotency_key,
            retain_bytes=retain_bytes,
            heartbeat=beat,
        )
        return job_handle(self._guest, await start_job(self._guest, self._jobs, checked, options))

    async def get(self, id: str) -> AsyncPipedJob | AsyncPtyJob:
        """Take a handle to the job under ``id``, reading from the start of its output.

        Args:
            id: The job's ID.

        Returns:
            A ``PipedJob`` or a ``PtyJob``.

        Raises:
            JobNotFoundError: There is none.
        """
        async with self._guest.translating():
            return job_handle(self._guest, await self._jobs.get(id))

    async def resume(self, cursor: str) -> AsyncPipedJob | AsyncPtyJob:
        """Take a handle to the job and the point in its output that a ``job.cursor`` named.

        Args:
            cursor: What ``job.cursor`` gave. It carries the job's scope.

        Returns:
            A ``PipedJob`` or a ``PtyJob``.

        Raises:
            JobNotFoundError: The job is not there, or its ID was used again.
        """
        async with self._guest.translating():
            return job_handle(self._guest, await self._jobs.resume(cursor))

    async def list(self) -> JobList:
        """List the jobs of the scope, in start order.

        Returns:
            The running jobs and the newest ended ones; ``omitted`` counts the rest,
            which ``get`` still finds.
        """
        async with self._guest.translating():
            return await self._jobs.list()

    async def remove_ended(self) -> tuple[str, ...]:
        """Delete every ended job of the scope, with its output.

        Returns:
            The IDs removed.
        """
        async with self._guest.translating():
            return await self._jobs.remove_ended()

    async def wipe(self, *, grace: Duration | None = None) -> tuple[Survivor, ...]:
        """Stop and delete every job of the scope.

        Args:
            grace: The time between SIGTERM and SIGKILL. Left out, the sandbox's default.

        Returns:
            What survived.
        """
        async with self._guest.translating():
            return await self._jobs.wipe(grace=grace)
