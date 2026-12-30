"""A sandbox, and how to create, find and list them."""

from __future__ import annotations

import builtins
import uuid
from collections.abc import AsyncIterator, Callable, Iterable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager
from datetime import datetime, timedelta
from functools import partial
from types import TracebackType
from typing import Final, Literal, Never, Self, TypeAlias, TypeVar, overload

from beyond_execd import AsyncSandbox as AsyncEngine
from beyond_execd import Frame, LocalPath, Reconnecting, Transfer

from beyond_sdk._async.commands import run_command, streaming
from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default_client import AsyncClientBound
from beyond_sdk._async.env import AsyncSandboxEnv
from beyond_sdk._async.files import AsyncFiles
from beyond_sdk._async.guest import AsyncGuest
from beyond_sdk._async.jobs import AsyncJobs
from beyond_sdk._async.live_logs import (
    AsyncLogs,
    count_live_logs,
    live_log_fields,
    open_logs,
)
from beyond_sdk._async.logs import AsyncStoredLogPager, AsyncStoredLogs
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._async.polling import poll_while
from beyond_sdk._async.sandbox_access import new_exec_token, preview_link, sign_ssh_key
from beyond_sdk._async.sandbox_connections import AsyncSandboxConnections
from beyond_sdk._async.sandbox_delete import delete_at_block_exit, delete_sandbox
from beyond_sdk._async.sandbox_fork import fork_sandbox
from beyond_sdk._async.sandbox_handle import SandboxAnswer, read_detail
from beyond_sdk._async.sandbox_start import start_sandbox
from beyond_sdk._async.sandbox_status import change_status
from beyond_sdk._async.sandbox_update import update_sandbox
from beyond_sdk._async.snapshots import AsyncSnapshot
from beyond_sdk._async.snapshotting import take_snapshot
from beyond_sdk._async.transfers import download, upload
from beyond_sdk._async.unfinished import CreatedSandbox, run_with_deadline
from beyond_sdk._checks import (
    Strings,
    as_sentence,
    check_filter,
    check_mapping,
    drop_tracebacks,
    reject,
    reject_unknown_arguments,
)
from beyond_sdk._command_checks import check_flag, check_script, check_stdin, checked_command
from beyond_sdk._deadline import NO_DEADLINE, Deadline, Progress, RepeatableRequest
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import (
    SandboxDetail,
    SandboxesCreateBody,
    SandboxesForkBody,
)
from beyond_sdk._handle import SDKHandle
from beyond_sdk._io_async import AsyncPending, pending
from beyond_sdk._models.commands import ExecResult
from beyond_sdk._models.env import EnvVars
from beyond_sdk._models.logs import LogCalculation, LogCounts, LogField
from beyond_sdk._models.metrics import METRIC_NAMES, MetricName, Metrics, metrics
from beyond_sdk._models.pages import Order, Page, following
from beyond_sdk._models.sandbox import (
    Activity,
    ExecToken,
    FailedState,
    ListStatus,
    PreviewLink,
    SandboxState,
    SshCertificate,
    StatusEvent,
    activity_state,
    event_type,
    sandbox_state,
)
from beyond_sdk._models.sandbox_options import (
    Outbound,
    Ports,
    RepoSpec,
    connection_list,
    lifetime,
    outbound_policy,
    port_list,
    readable_name,
    repo_input,
)
from beyond_sdk._models.secret import Secret
from beyond_sdk._models.snapshots import SnapshotMode, StartupSpec
from beyond_sdk._models.times import Duration, moment, optional_moment, rfc3339, span, whole_seconds
from beyond_sdk._models.volumes import VolumeMounts, volume_inputs
from beyond_sdk._sealing.env_vars import plan_vars
from beyond_sdk.errors import (
    BadInputError,
    StartFailedError,
)

_ApiStatus: TypeAlias = Literal[
    "created",
    "active",
    "degraded",
    "inactive",
    "failed",
    "paused",
    "stopping",
    "draining",
    "deleting",
    "deleted",
]

#: On its way out: it will not start, and nothing will run there again.
_LEAVING = ("draining", "stopping", "deleting", "deleted")


class _LeftOut(str):
    """The default of a source that was not passed. ``None`` is not that: it is refused."""

    __slots__ = ()

    def __repr__(self) -> str:
        return "<left out>"


_LEFT_OUT: Final[str] = _LeftOut()

T = TypeVar("T")


class AsyncSandbox(AsyncClientBound, SDKHandle):
    """A virtual machine to run code in.

    ``create`` makes one that this program owns and that is deleted at the end of its ``async with``
    block. ``connect`` and ``list`` give handles on existing ones, which are not context managers,
    so leaving a block never deletes a sandbox you did not create.

    A sandbox is billed while it exists. It outlives this program until ``delete()``, its ``ttl`` or
    its ``idle_ttl`` ends it.

    A handle reads the sandbox when it is made and on each call that changes it. It does not follow
    changes made elsewhere: call ``refresh()`` for that.
    """

    _id: str
    _name: str
    _core: AsyncCore
    #: A list leaves out the URLs and the traffic token.
    _listed: bool
    _traffic: Secret | None
    _preview_url: str | None
    _exec_url: str | None
    _port_urls: Mapping[str, str]
    _state: SandboxState
    #: Its commands and files.
    _guest: AsyncGuest

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: SandboxAnswer, *, listed: bool = False) -> Self:
        sandbox = cls.__new__(cls)
        sandbox._core = core
        sandbox._id = wire.id
        sandbox._name = wire.name
        sandbox._listed = listed
        sandbox._traffic = None
        sandbox._preview_url = None
        sandbox._exec_url = None
        sandbox._port_urls = {}
        sandbox._state = sandbox_state(wire)
        sandbox._update_from(wire)
        sandbox._guest = AsyncGuest(sandbox)
        return sandbox

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, name={self.name!r}, "
            f"status={self._state.status!r})"
        )

    @property
    def id(self) -> str:
        """The sandbox's ID, which ``connect`` and ``delete_by_id`` take."""
        return self._id

    @property
    def name(self) -> str:
        """The name it was given, or the one made up for it."""
        return self._name

    @property
    def state(self) -> SandboxState:
        """Everything the API says about the sandbox, as of the last call that read it.

        ``refresh()`` reads again.
        """
        return self._state

    @property
    def expires_at(self) -> datetime | None:
        """When it will be deleted, or ``None`` for no deadline.

        Pausing does not stop this clock. It is ``state.expires_at``.
        """
        return self._state.expires_at

    # Create, connect, list.

    @overload
    @classmethod
    def create(
        cls,
        *,
        repo: RepoSpec | None = None,
        name: str | None = None,
        app_id: str | None = None,
        region: str | None = None,
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        connection_ids: list[str] | tuple[str, ...] | None = None,
        connections: list[str] | tuple[str, ...] | None = None,
        env_vars: EnvVars | None = None,
        http_ports: Ports | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        private_networking: bool | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        volumes: VolumeMounts | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncPending[AsyncOwnedSandbox]: ...

    @overload
    @classmethod
    def create(
        cls,
        *,
        snapshot_id: str,
        name: str | None = None,
        app_id: str | None = None,
        region: str | None = None,
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        connection_ids: list[str] | tuple[str, ...] | None = None,
        connections: list[str] | tuple[str, ...] | None = None,
        env_vars: EnvVars | None = None,
        http_ports: Ports | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        private_networking: bool | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        volumes: VolumeMounts | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncPending[AsyncOwnedSandbox]: ...

    @overload
    @classmethod
    def create(
        cls,
        *,
        template: str,
        name: str | None = None,
        app_id: str | None = None,
        region: str | None = None,
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        connection_ids: list[str] | tuple[str, ...] | None = None,
        connections: list[str] | tuple[str, ...] | None = None,
        env_vars: EnvVars | None = None,
        http_ports: Ports | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        private_networking: bool | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        volumes: VolumeMounts | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncPending[AsyncOwnedSandbox]: ...

    #: Matches nothing that is right: it is how a checker names a misspelt argument.
    @overload
    @classmethod
    def create(
        cls,
        *,
        name: str | None = None,
        app_id: str | None = None,
        region: str | None = None,
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        connection_ids: list[str] | tuple[str, ...] | None = None,
        connections: list[str] | tuple[str, ...] | None = None,
        env_vars: EnvVars | None = None,
        http_ports: Ports | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        private_networking: bool | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        volumes: VolumeMounts | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
        **unknown: Never,
    ) -> AsyncPending[AsyncOwnedSandbox]: ...

    @classmethod
    @pending
    async def create(
        cls,
        *,
        name: str | None = None,
        app_id: str | None = None,
        region: str | None = None,
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        connection_ids: list[str] | tuple[str, ...] | None = None,
        connections: list[str] | tuple[str, ...] | None = None,
        env_vars: EnvVars | None = None,
        http_ports: Ports | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        private_networking: bool | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        volumes: VolumeMounts | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
        repo: RepoSpec | None = None,
        snapshot_id: str = _LEFT_OUT,
        template: str = _LEFT_OUT,
        **unknown: object,
    ) -> AsyncOwnedSandbox:
        """Make a sandbox and return once it is ``active``.

        Every argument is optional. A sandbox costs money until it is deleted: its ``ttl`` deletes
        it, and so does leaving its ``async with`` block. Give at most one of ``repo``,
        ``snapshot_id`` and ``template``; with none, it starts blank.

        Args:
            name: What to call it. Left out, a name is made up.
            app_id: The project it belongs to. Left out, the workspace's default project.
            region: Where it runs, for good. A snapshot, template or volume of another region is
                refused. Left out, the API picks: see ``state.region``.
            labels: Your own keys and values, to find it by with ``list``. Left out, none.
            vcpus: The most CPUs it may use, billed on use. Left out, the API's default.
            memory_mb: The most memory in MiB, billed on use. Left out, the API's default.
            connection_ids: AWS or Google Cloud connections that must be ready before returning.
            connections: Workspace names instead of IDs. A retry with the same key keeps the
                accepted IDs. Choose IDs if new requests must never use a reassigned name.
                Installation shares the startup deadline. On failed installation a new sandbox is
                removed unless you supplied an idempotency key that could be a replay.
            env_vars: Variables by name. ``{"value": v, "allowed_hosts": [...]}`` is a secret, which
                the sandbox only sees as a placeholder. ``{"value": v, "secret": False}`` is a
                setting, which programs can read. ``{"from": "groups.NAME.KEY"}`` takes a shared
                variable. They are encrypted on this machine. Left out, none.
            http_ports: Ports to publish; the first is what ``url()`` answers with. Left out, the
                API's default; ``[]`` publishes none.
            ttl: Seconds or a ``timedelta`` from now until it is deleted, even while busy or paused.
                ``math.inf`` is no deadline. Left out, the API's default.
            idle_ttl: How long it may be idle before it is deleted. ``math.inf`` is no limit.
                Left out, the API's default.
            private_networking: Whether your other sandboxes can reach it over the private network.
                It cannot be changed later. Left out, off.
            public_traffic: Whether anyone can reach its ports. Left out, off: requests then need
                ``traffic_access_token()``.
            outbound: Which addresses it may connect to. Left out, all of them.
            volumes: Disks to mount, which outlive the sandbox and are billed until deleted. Left
                out, none.
            idempotency_key: The same key with the same options gives the same sandbox, so the call
                is safe to repeat. With ``env_vars`` that holds only on the same client, which
                encrypts them once. Left out, a new key.
            wait_timeout: How long to wait for it to start, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes. Running out keeps the sandbox.
            repo: A GitHub repository to clone before this returns. Left out, none.
            snapshot_id: The snapshot to start from. Left out, none. ``None`` is refused.
            template: The template to start from: ``name`` for its newest ready build, ``name:tag``
                for the tagged one. Left out, none. ``None`` is refused.
            **unknown: Takes no argument. A misspelt name raises ``TypeError``.

        Returns:
            The new sandbox, which deletes itself at the end of an ``async with`` block.

        Raises:
            StartFailedError: It did not start. The sandbox stays until you delete it.
            WaitTimeoutError: ``wait_timeout`` ran out. The error names what exists.
            NotFoundError: There is no such template or snapshot.
            RegionUnknownError: There is no such region. The message lists the ones there are.
            RegionMismatchError: The snapshot, template or a volume is in another region.
            PlanLimitError: Your plan allows no more sandboxes, or not this size.
            CreateRateError: Too many were created in too short a time.

        If the call is cancelled or interrupted, what it made is deleted within 10 seconds, and what
        could not be deleted is reported as a ``BeyondCleanupWarning``. A sandbox that an earlier
        call made with your own ``idempotency_key`` is kept.

        Example:
            ```python
            async with AsyncSandbox.create(
                template="web",
                env_vars={"API_KEY": {"value": api_key, "allowed_hosts": ["api.example.com"]}},
                http_ports=[3000],
            ) as sandbox:
                print(sandbox.url())
            ```
        """
        try:
            reject_unknown_arguments("create", unknown)
            if connection_ids is not None and connections is not None:
                reject("Choose either connections or connection_ids.")
            plan = None if env_vars is None else plan_vars(env_vars)
        except BaseException as error:
            drop_tracebacks(error)  # theirs held the values
            raise
        finally:
            env_vars = None  # not in a traceback's locals from here on
        core = cls._client()
        # Checked before anything is sent. A ``None`` here would make a blank sandbox instead.
        sources: dict[str, object] = {"snapshot_id": snapshot_id, "template": template}
        for source, value in sources.items():
            if value is None:
                msg = f"{source} is None. Leave it out for a blank sandbox."
                raise BadInputError(msg)
        key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
        if labels is not None:
            check_mapping("labels", labels)
        body = SandboxesCreateBody(
            name=readable_name(key) if name is None else name,
            snapshot_id=None if snapshot_id is _LEFT_OUT else snapshot_id,
            template=None if template is _LEFT_OUT else template,
            app_id=app_id,
            region=region,
            repo=None if repo is None else repo_input(repo),
            connection_ids=None if connection_ids is None else connection_list(connection_ids),
            connections=None if connections is None else connection_list(connections, names=True),
            labels=None if labels is None else dict(labels),
            vcpus=vcpus,
            memory_mb=memory_mb,
            http_ports=None if http_ports is None else port_list("http_ports", http_ports),
            ttl_seconds=lifetime("ttl", ttl),
            idle_ttl_seconds=lifetime("idle_ttl", idle_ttl),
            private_networking=private_networking,
            public_traffic=public_traffic,
            outbound=None if outbound is None else outbound_policy(outbound),
            volumes=None if volumes is None else volume_inputs(volumes),
        )
        repeatable = RepeatableRequest(
            call=core.call_name("Sandbox.create"),
            idempotency_key=key,
            sandbox_name=body.name,
            caller_chose_key=idempotency_key is not None,
        )
        handle = partial(AsyncOwnedSandbox._from_sdk, core)
        return await start_sandbox(
            core, plan, body, repeatable, wait_timeout=wait_timeout, handle=handle
        )

    @classmethod
    async def connect(cls, id: str, *, wait_timeout: Duration | None = None) -> AsyncSandbox:
        """Get a handle on an existing sandbox by its ID.

        If it is still starting, this waits for that. It never wakes or resumes a sandbox.

        Args:
            id: The sandbox's ID.
            wait_timeout: How long to wait while it starts, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes.

        Returns:
            The sandbox, whatever state it is in. It is not a context manager.

        Raises:
            NotFoundError: There is no such sandbox.
            WaitTimeoutError: It was still starting after ``wait_timeout``.

        Example:
            ```python
            sandbox = await AsyncSandbox.connect(sandbox_id)
            print(sandbox.state.status)
            ```
        """
        core = cls._client()
        deadline = Deadline.for_wait(wait_timeout)

        async def work() -> AsyncSandbox:
            found = await read_detail(core, operations.sandboxes_get(id), deadline)
            sandbox = AsyncSandbox._from_sdk(core, found)
            await sandbox._wait_while_starting(deadline)
            return sandbox

        return await run_with_deadline(
            f"start of sandbox {id}", Progress(core.call_name, sandbox_ids=(id,)), deadline, work
        )

    @classmethod
    def list(
        cls,
        *,
        labels: Mapping[str, str] | None = None,
        app_id: str | None = None,
        snapshot_id: str | None = None,
        volume_id: str | None = None,
        name: str | None = None,
        search: str | None = None,
        status: builtins.list[ListStatus] | tuple[ListStatus, ...] | None = None,
        order: Literal["newest", "oldest"] = "newest",
    ) -> AsyncPager[AsyncSandbox]:
        """List your sandboxes, a page at a time.

        A sandbox from a list has no URLs, traffic token or volumes until you ``refresh()`` it.
        Nothing is read until the result is iterated or ``page()`` is called.

        Args:
            labels: Only those with all of these labels. An empty dict is refused. Left out, any.
            app_id: Only those of this project. Left out, any.
            snapshot_id: Only those started from this snapshot. Left out, any.
            volume_id: Only the one that has this volume. Left out, any.
            name: Only those of exactly this name. Left out, any.
            search: Only those whose name starts with this, in any case, or whose ID is exactly
                this. Left out, any.
            status: Only those in one of these states. An empty list is refused. Left out, any.
            order: ``"newest"`` or ``"oldest"`` first, by creation. Left out, newest.

        Returns:
            A pager that yields the sandboxes.

        Example:
            ```python
            async for sandbox in AsyncSandbox.list(labels={"job": "nightly"}, status=["active"]):
                print(sandbox.id, sandbox.name)
            ```
        """
        core = cls._client()
        if labels is not None:
            check_mapping("labels", labels)
            if not labels:
                msg = "labels is empty. Leave it out to list every sandbox."
                raise BadInputError(msg)
        if status is not None:
            check_filter("status", status)
        pairs = tuple(f"{key}:{value}" for key, value in (labels or {}).items())
        statuses: tuple[_ApiStatus, ...] = tuple(
            "created" if each == "starting" else each for each in status or ()
        )

        async def load(after: str | None, limit: int | None) -> Page[AsyncSandbox]:
            answer = await core.http.send(
                operations.sandboxes_list(
                    label=pairs,
                    app_id=app_id,
                    snapshot_id=snapshot_id,
                    volume_id=volume_id,
                    name=name,
                    search=search,
                    status=statuses,
                    after=after,
                    limit=limit,
                    sort_by="+created_at" if order == "oldest" else None,
                )
            )
            return Page(
                tuple(AsyncSandbox._from_sdk(core, item, listed=True) for item in answer.data),
                following(answer),
            )

        return paged(load)

    # Reading and waiting.

    def _update_from(self, wire: SandboxAnswer) -> None:
        self._state = sandbox_state(wire)
        if isinstance(wire, SandboxDetail):
            if wire.exec_url is not None:
                self._exec_url = wire.exec_url
            if wire.preview_url is not None:
                self._preview_url = wire.preview_url
            if wire.port_urls is not None:
                self._port_urls = wire.port_urls
            if wire.traffic_access_token is not None:
                self._traffic = Secret(wire.traffic_access_token)
        if wire.public_traffic is True:
            self._traffic = None

    async def _read(
        self, deadline: Deadline, *, wait: Literal["active", "ready"] | None = None
    ) -> SandboxDetail:
        """Read detail, optionally waiting for startup or the required connections."""
        wire = await read_detail(
            self._core,
            operations.sandboxes_get(self.id, wait=wait),
            deadline,
        )
        self._listed = False
        self._update_from(wire)
        return wire

    async def _wait_while_starting(self, deadline: Deadline) -> None:
        async def read(*, hold: bool) -> SandboxDetail:
            return await self._read(deadline, wait="active" if hold else None)

        await poll_while(
            deadline,
            lambda: self._state.status == "starting" or self._listed,
            read,
        )

    def _prefetch_token(self) -> None:
        self._guest.front.prefetch()

    def _forget_token(self) -> None:
        self._guest.front.forget()

    async def _wait_until_started(self, deadline: Deadline, *, advice: str | None = None) -> None:
        """Waits out ``starting``. Anything but a running sandbox is ``StartFailedError``.

        Its message ends in ``advice``, or else says how to delete the sandbox.
        """
        await self._wait_while_starting(deadline)
        state = self._state
        if isinstance(state, FailedState):
            if advice is None:
                delete = self._core.call_name("Sandbox.delete_by_id")
                advice = f'It still exists: delete it with {delete}("{self.id}").'
            failure = as_sentence(str(state.error_message))
            message = f"Sandbox {self.id} failed to start: {failure} {advice}".rstrip()
            raise StartFailedError(message, sandbox_id=self.id)
        if state.status in _LEAVING:
            msg = f"Sandbox {self.id} was {state.status} before it started."
            raise StartFailedError(msg, sandbox_id=self.id)

    async def refresh(self) -> SandboxState:
        """Read the sandbox again.

        Returns:
            Its state as of now, which ``state`` also holds from here on.

        Raises:
            NotFoundError: The sandbox is gone.
        """
        await self._read(NO_DEADLINE)
        return self._state

    # Run.

    async def exec(
        self,
        command: Strings,
        *,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        stdin: str | bytes | None = None,
        timeout: Duration | None = None,
        check: bool = False,
    ) -> ExecResult:
        """Run a command in the sandbox and wait for what it did.

        No shell reads the arguments (``shell`` does). A command that fails is a result, not an
        error, unless ``check`` is set. It is sent once: if the answer is lost, the error says so
        and you look at what it changed before running it again.

        With ``asyncio``, cancelling the task stops the wait. The command may have run.

        Args:
            command: The program and its arguments, such as ``["ls", "-la"]``.
            cwd: The directory to run in. Left out, the sandbox's working directory.
            env: Plain variables for this command only, which it can read. Secrets belong in the
                sandbox's ``env_vars``. Left out, none are added.
            stdin: What the command reads from stdin, which is then closed. Left out, stdin is
                empty.
            timeout: Seconds or a ``timedelta`` after which the sandbox stops it. ``math.inf`` is no
                limit. Left out, no limit.
            check: Raise when it does not exit 0. Left out, the result says.

        Returns:
            The exit code and what was written.

        Raises:
            CommandFailedError: ``check`` is set and it did not exit 0.
            CommandTimeoutError: It ran longer than ``timeout``.
            OutputTooLargeError: It ran, and printed more than one answer carries.
            OutcomeUnknownError: No answer came: it may or may not have run.
            PausedError: The sandbox is paused.
            NotFoundError: The sandbox is deleted.

        If the call is cancelled or interrupted, the command may have run.

        Example:
            ```python
            result = await sandbox.exec(["git", "status"], cwd="/workspace", timeout=30)
            print(result.exit_code, result.stdout)
            ```
        """
        try:
            checked = checked_command(command, cwd, env, timeout)
            check_stdin(stdin)
            check_flag("check", check)
        finally:
            env = None  # not in a traceback's locals
        return await run_command(self._guest, checked, stdin, check=check)

    async def shell(
        self,
        script: str,
        *,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        stdin: str | bytes | None = None,
        timeout: Duration | None = None,
        check: bool = False,
    ) -> ExecResult:
        """Run a line or a script of shell, as ``exec(["sh", "-c", script])`` does.

        Never put text you do not trust into ``script``: pass it in ``env`` or ``stdin``.

        Args:
            script: The shell code.
            cwd: The directory to run in. Left out, the sandbox's working directory.
            env: Plain variables for this script only, which it can read. Left out, none are
                added.
            stdin: What the script reads from stdin, which is then closed. Left out, stdin is empty.
            timeout: Seconds or a ``timedelta`` after which the sandbox stops it. ``math.inf`` is no
                limit. Left out, no limit.
            check: Raise when it does not exit 0. Left out, the result says.

        Returns:
            The exit code and what was written.

        Raises:
            CommandFailedError: ``check`` is set and it did not exit 0.
            CommandTimeoutError: It ran longer than ``timeout``.
            OutputTooLargeError: It ran, and printed more than one answer carries.
            OutcomeUnknownError: No answer came: it may or may not have run.
            PausedError: The sandbox is paused.
            NotFoundError: The sandbox is deleted.

        If the call is cancelled or interrupted, the script may have run.

        Example:
            ```python
            await sandbox.shell("npm ci && npm test", cwd="/workspace", check=True)
            ```
        """
        try:
            check_script(script)
            checked = checked_command(("sh", "-c", script), cwd, env, timeout)
            check_stdin(stdin)
            check_flag("check", check)
        finally:
            env = None  # not in a traceback's locals
        return await run_command(self._guest, checked, stdin, check=check)

    def stream(
        self,
        command: Strings,
        *,
        cwd: str | None = None,
        env: Mapping[str, str] | None = None,
        timeout: Duration | None = None,
    ) -> AbstractAsyncContextManager[AsyncIterator[Frame]]:
        """Run a command and get its output as it comes.

        The last frame is ``Exit``, ``Killed`` or ``TimedOut``. Leaving the block ends the command.
        For one that should go on, use ``jobs``.

        Args:
            command: The program and its arguments.
            cwd: The directory to run in. Left out, the sandbox's working directory.
            env: Plain variables for this command only, which it can read. Left out, none are
                added.
            timeout: Seconds or a ``timedelta`` after which the sandbox stops it: the loop then
                gives ``TimedOut`` and raises. ``math.inf`` is no limit. Left out, no limit.

        Returns:
            A context manager that gives the frames.

        Raises:
            CommandTimeoutError: It ran longer than ``timeout``.
            OutcomeUnknownError: The stream broke: it may or may not have run to its end.
            PausedError: The sandbox is paused.
            NotFoundError: The sandbox is deleted.

        Example:
            ```python
            async with sandbox.stream(["npm", "install"], cwd="/workspace") as frames:
                async for frame in frames:
                    if isinstance(frame, Stdout):
                        print(frame.data.decode(errors="replace"), end="")
            ```
        """
        try:
            checked = checked_command(command, cwd, env, timeout)
        finally:
            env = None  # not in a traceback's locals
        return streaming(self._guest, checked)

    # Files.

    @property
    def files(self) -> AsyncFiles:
        """The sandbox's files: read, write, list, search and delete."""
        return AsyncFiles._from_sdk(self._guest)

    async def upload(self, sources: LocalPath | Sequence[LocalPath], remote_dir: str) -> Transfer:
        """Copy a folder's contents, or files and folders, into a folder of the sandbox.

        What else the folder holds stays. It is all or nothing, and the tree is read as it is sent.

        Args:
            sources: A folder on this machine, whose contents are copied, or one file, or a list of
                paths, each copied under its own name.
            remote_dir: The folder in the sandbox, made if missing.

        Returns:
            What was copied.

        Raises:
            NotFoundError: A source is not on this machine.
            ArchiveConflictError: A file would go where a folder is, or the reverse.
            TransportError: The connection failed; if the message says that nothing was written,
                it was not.

        Example:
            ```python
            await sandbox.upload("project", "/workspace/project")
            ```
        """
        return await upload(self._guest, sources, remote_dir)

    async def download(self, remote_path: str, local: LocalPath) -> Transfer:
        """Copy a file or a folder of the sandbox to this machine.

        A folder is copied into ``local``, which keeps what else it holds. A file goes into
        ``local`` when that is a folder, else it becomes ``local``. A new folder or a single file
        arrives whole or not at all. Into a folder that is there, each file arrives whole and what
        can be refused is refused before anything moves, but a disk failure half way through the
        move can leave some files moved.

        The sandbox is not trusted: nothing is written through a link or outside ``local``, links
        that lead out are skipped and listed, and pipes and devices are refused.

        Args:
            remote_path: The file or folder in the sandbox.
            local: Where it goes on this machine.

        Returns:
            What was copied.

        Raises:
            NotFoundError: Nothing is at ``remote_path``.
            IsDirectoryError: A file would go where a folder is on this machine.
            ProtocolError: The sandbox sent what would be written outside ``local``.

        Example:
            ```python
            copied = await sandbox.download("/workspace/dist", "dist")
            print(copied.files)
            ```
        """
        return await download(self._guest, remote_path, local)

    # Pause, resume, restart.

    async def pause(
        self, *, if_version: int | None = None, wait_timeout: Duration | None = None
    ) -> None:
        """Stop its compute, keeping memory and disk.

        Returns once it is paused. A paused sandbox runs nothing and wakes only with ``resume()``.
        Its ``ttl`` clock runs on.

        Args:
            if_version: Pause only if ``state.version`` is still this one. Left out, pause it as it
                is.
            wait_timeout: How long to wait until it is paused, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes.

        Raises:
            VersionConflictError: It changed since ``if_version``.
            ActionRefusedError: The pause was refused.
            ActionTimedOutError: It got no confirmation in time, and may still happen.
            WaitTimeoutError: ``wait_timeout`` ran out. The pause goes on.
        """
        await change_status(self, "pause", if_version, wait_timeout)

    async def resume(
        self,
        *,
        acknowledge_case: str | None = None,
        if_version: int | None = None,
        wait_timeout: Duration | None = None,
    ) -> None:
        """Wake a paused sandbox and return once it is ``active``.

        If its memory could not be saved, it starts from its files and running programs are gone.
        The API does not say which of the two happened.

        Args:
            acknowledge_case: ``state.abuse_case.id``, to close the case that holds the sandbox and
                resume it. Look at what ran in it first: the same behaviour pauses it again. Left
                out, a sandbox that a case holds stays paused.
            if_version: Resume only if ``state.version`` is still this one. Left out, resume it as
                it is.
            wait_timeout: How long to wait until it is active, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes.

        Raises:
            VersionConflictError: It changed since ``if_version``.
            StartFailedError: It failed to start again.
            ActionRefusedError: The resume was refused.
            ActionTimedOutError: It got no confirmation in time, and may still happen.
            WaitTimeoutError: ``wait_timeout`` ran out. The resume goes on.
        """
        await change_status(
            self, "resume", if_version, wait_timeout, acknowledge_case=acknowledge_case
        )

    async def restart(
        self,
        *,
        idempotency_key: str | None = None,
        if_version: int | None = None,
        wait_timeout: Duration | None = None,
    ) -> None:
        """Restart the sandbox, stopping the programs that run in it.

        The list of jobs stays, with how each ended and its output. A restart that is already going
        on is waited out and then this one is sent, since that one lacks what you changed since it
        began.

        Args:
            idempotency_key: The same key soon after does not restart a second time; much later, it
                does. Left out, a new key.
            if_version: Restart only if ``state.version`` is still this one. Left out, restart it as
                it is.
            wait_timeout: How long to wait until it is active again, in seconds or as a
                ``timedelta``. ``math.inf`` is no limit. Left out, 10 minutes.

        Raises:
            VersionConflictError: It changed since ``if_version``.
            StartFailedError: It failed to start again.
            ActionRefusedError: The restart was refused.
            ActionTimedOutError: It got no confirmation in time, and may still happen.
            WaitTimeoutError: ``wait_timeout`` ran out. The restart goes on.
        """
        await change_status(
            self, "restart", if_version, wait_timeout, idempotency_key=idempotency_key
        )

    # Change and delete.

    async def update(
        self,
        *,
        labels: Mapping[str, str | None] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        http_ports: Ports | None = None,
        public_traffic: bool | None = None,
        outbound: Outbound | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        if_version: int | None = None,
    ) -> SandboxState:
        """Change a running sandbox, and return once the change is in force.

        What you leave out, or give as ``None``, stays as it is. A new ``vcpus`` or ``memory_mb`` is
        saved now and takes effect at the next ``restart()``.

        Args:
            labels: Labels to set. One whose value is ``None`` is removed; the others stay.
            vcpus: The most CPUs it may use. ``state.needs_restart`` says that a restart is due.
            memory_mb: The most memory in MiB. It also waits for a restart.
            http_ports: The ports to publish, the first for ``url()``. They replace the published
                ones.
            public_traffic: Whether anyone can reach its ports.
            outbound: Which addresses it may connect to.
            ttl: Seconds or a ``timedelta`` from now until it is deleted. ``math.inf`` takes the
                deadline away.
            idle_ttl: How long it may be idle before it is deleted. ``math.inf`` takes the
                limit away.
            if_version: Change it only if ``state.version`` is still this one. Left out, change it
                as it is.

        Returns:
            The sandbox's state after the change.

        Raises:
            ChangeNotAppliedError: The change was saved and is not in force yet; ``saved`` names it.
            VersionConflictError: It changed since ``if_version``.
            ActionRefusedError: The change was refused.
            ActionTimedOutError: It got no confirmation in time, and may still happen.
            WaitTimeoutError: It was not in force after 10 minutes.
        """
        await update_sandbox(
            self,
            labels=labels,
            vcpus=vcpus,
            memory_mb=memory_mb,
            http_ports=http_ports,
            public_traffic=public_traffic,
            outbound=outbound,
            ttl=ttl,
            idle_ttl=idle_ttl,
            if_version=if_version,
        )
        return self._state

    async def delete(self, *, if_version: int | None = None) -> None:
        """Delete the sandbox and everything on its disk.

        Returns once the API accepts it; cleanup follows. Named volumes and snapshots stay. Deleting
        a sandbox that is gone is not an error.

        Args:
            if_version: Delete only if ``state.version`` is still this one. Left out, delete it as
                it is.

        Raises:
            VersionConflictError: It changed since ``if_version``.
        """
        await self._delete(if_version, NO_DEADLINE)

    @classmethod
    async def delete_by_id(cls, id: str, *, if_version: int | None = None) -> None:
        """Delete a sandbox by its ID, without reading it first.

        It does what ``sandbox.delete()`` does. Deleting a sandbox that is gone is not an error.

        Args:
            id: The sandbox's ID.
            if_version: Delete only if its version is still this one. Left out, delete it as it is.

        Raises:
            VersionConflictError: It changed since ``if_version``.
        """
        await delete_sandbox(cls._client(), id, if_version, NO_DEADLINE)

    async def _delete(self, if_version: int | None, deadline: Deadline) -> None:
        await delete_sandbox(self._core, self.id, if_version, deadline)
        self._guest.front.forget()

    def _for_cleanup(self) -> CreatedSandbox:
        """For cleaning up: how to tell whether to delete it, and how to."""
        return CreatedSandbox(
            self.id,
            self._state.created_at,
            self._state.status == "starting",
            partial(self._delete, None),
        )

    # Copy.

    @overload
    def fork(
        self,
        *,
        mode: Literal["memory"] | None = None,
        count: int | None = None,
        env_vars: EnvVars | None = None,
        labels: Mapping[str, str | None] | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncPending[AsyncForks]: ...

    @overload
    def fork(
        self,
        *,
        mode: Literal["filesystem"],
        vcpus: int | None = None,
        memory_mb: int | None = None,
        count: int | None = None,
        env_vars: EnvVars | None = None,
        labels: Mapping[str, str | None] | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncPending[AsyncForks]: ...

    #: Matches nothing that is right: it is how a checker names a misspelt argument.
    @overload
    def fork(
        self,
        *,
        count: int | None = None,
        env_vars: EnvVars | None = None,
        labels: Mapping[str, str | None] | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
        **unknown: Never,
    ) -> AsyncPending[AsyncForks]: ...

    @pending
    async def fork(
        self,
        *,
        mode: Literal["memory", "filesystem"] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
        count: int | None = None,
        env_vars: EnvVars | None = None,
        labels: Mapping[str, str | None] | None = None,
        ttl: Duration | None = None,
        idle_ttl: Duration | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
        **unknown: object,
    ) -> AsyncForks:
        """Start copies of this sandbox and return once all are ``active``.

        Each copy is a sandbox of its own, billed like one. It gets its own copy of the volumes,
        keeps this sandbox's variables and, of its linked accounts, only the one its repository is
        read through. Leaving the ``async with`` block of the result deletes all the copies.

        Args:
            mode: ``"memory"``: each copy carries on where this one is, programs and all, at the
                same size, while this one pauses a few seconds and its open connections drop.
                ``"filesystem"``: files only, and the copies boot. Left out, ``"memory"``.
            vcpus: The most CPUs of each copy, with ``"filesystem"`` only. Left out, this sandbox's.
            memory_mb: The most memory in MiB of each copy, with ``"filesystem"`` only. Left out,
                this sandbox's.
            count: How many copies. Left out, the API's default.
            env_vars: Variables as for ``create``; a name replaces this sandbox's. A program already
                running in a ``"memory"`` copy keeps the values it started with; new commands see
                yours. Left out, none change.
            labels: Labels on the copies. One whose value is ``None`` is not carried over. Left out,
                this sandbox's.
            ttl: Seconds or a ``timedelta`` until each copy is deleted. ``math.inf`` is no deadline.
                Left out, each gets the API's default, counted from its own start.
            idle_ttl: How long a copy may be idle before it is deleted. ``math.inf`` is no limit.
                Left out, the API's default.
            idempotency_key: The same key with the same options gives the same copies, so the call
                is safe to repeat. Left out, a new key.
            wait_timeout: How long to wait for them to start, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes. Running out keeps the copies.
            **unknown: Takes no argument. A misspelt name raises ``TypeError``.

        Returns:
            The copies, as a tuple.

        Raises:
            ForkFailedError: A copy did not start, and the others were deleted.
            WaitTimeoutError: ``wait_timeout`` ran out. The error names the copies.
            PlanLimitError: Your plan allows no more sandboxes.

        If the call is cancelled or interrupted, the copies are deleted as ``create`` deletes what
        it made.

        Example:
            ```python
            async with sandbox.fork(count=3) as copies:
                for each in copies:
                    print(each.id)
            ```
        """
        try:
            reject_unknown_arguments("fork", unknown)
            plan = None if env_vars is None else plan_vars(env_vars)
        except BaseException as error:
            drop_tracebacks(error)  # theirs held the values
            raise
        finally:
            env_vars = None
        if labels is not None:
            check_mapping("labels", labels)
        handle = partial(AsyncOwnedSandbox._from_sdk, self._core)
        children = await fork_sandbox(
            self,
            plan,
            SandboxesForkBody(
                count=count,
                mode=mode,
                labels=None if labels is None else dict(labels),
                ttl_seconds=lifetime("ttl", ttl),
                idle_ttl_seconds=lifetime("idle_ttl", idle_ttl),
                vcpus=vcpus,
                memory_mb=memory_mb,
            ),
            idempotency_key=idempotency_key,
            wait_timeout=wait_timeout,
            handle=handle,
        )
        return AsyncForks(children, self._core)

    @overload
    async def snapshot(
        self,
        *,
        mode: SnapshotMode | None = None,
        startup: StartupSpec | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncSnapshot: ...

    @overload
    async def snapshot(
        self,
        *,
        template: str,
        tags: Strings | None = None,
        note: str | None = None,
        mode: SnapshotMode | None = None,
        startup: StartupSpec | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncSnapshot: ...

    async def snapshot(
        self,
        *,
        template: str | None = None,
        tags: Strings | None = None,
        note: str | None = None,
        mode: SnapshotMode | None = None,
        startup: StartupSpec | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncSnapshot:
        """Save a copy of this sandbox and return once it is ready.

        A snapshot outlives the sandbox and is billed until you delete it. ``Sandbox.create`` starts
        from it with ``snapshot_id``. It includes the sandbox's volumes.

        Args:
            template: Also save it as the next build of this template. Left out, it has none.
            tags: Tags for that build, which needs ``template``. A tag another build has moves here.
                Left out, none.
            note: A note on that build, which needs ``template``. Left out, none.
            mode: ``"memory"`` keeps the running programs, ``"filesystem"`` the files only. Left
                out, ``"memory"``.
            startup: A program to start, and wait for, before the copy is taken. Left out, none.
            idempotency_key: The same key returns the first snapshot, so the call is safe to repeat.
                If that one failed, it makes a new one. Left out, a new key.
            wait_timeout: How long to wait until it is ready, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes. Running out keeps the snapshot.

        Returns:
            The ready snapshot.

        Raises:
            SnapshotFailedError: The capture failed.
            PausedError: The sandbox is paused. ``resume()`` it first.
            SnapshotLimitError: Your plan allows no more snapshots.
            WaitTimeoutError: ``wait_timeout`` ran out. The error names the snapshot.

        Example:
            ```python
            snapshot = await sandbox.snapshot(template="web", tags=["prod"])
            async with AsyncSandbox.create(snapshot_id=snapshot.id) as clone:
                print(clone.id)
            ```
        """
        return await take_snapshot(
            self._core,
            self.id,
            mode=mode,
            template=template,
            tags=tags,
            note=note,
            startup=startup,
            idempotency_key=idempotency_key,
            wait_timeout=wait_timeout,
        )

    # Reach it.

    def _require_full_read(self) -> None:
        if self._listed:
            error = BadInputError(f"A listed sandbox has no URLs or traffic token: {self.id}.")
            error.hint = "Call refresh() on it first."
            raise error

    def url(self, port: int | None = None) -> str | None:
        """Give the public address of a published port.

        A request to a port that is not public needs the header ``Beyond-Traffic-Access-Token`` with
        ``traffic_access_token()``.

        Args:
            port: One of ``state.http_ports``. Left out, the first of them.

        Returns:
            The URL, or ``None`` if that port is not published.

        Raises:
            BadInputError: The sandbox came from ``list``, which reads no URLs: ``refresh()`` it.
        """
        self._require_full_read()
        ports = self._state.http_ports
        wanted = port if port is not None else (ports[0] if ports else None)
        if wanted is None or wanted not in ports:
            return None
        if wanted == ports[0]:
            return self._preview_url
        return self._port_urls.get(str(wanted))

    def traffic_access_token(self) -> Secret | None:
        """Give the token that reaches a private port from code.

        Send it as the ``Beyond-Traffic-Access-Token`` header. It lasts as long as the sandbox and
        cannot be revoked: if it leaks, delete the sandbox.

        Returns:
            The token, or ``None`` for a public sandbox, which needs none.

        Raises:
            BadInputError: The sandbox came from ``list``, which reads no token: ``refresh()`` it.
        """
        self._require_full_read()
        return self._traffic

    async def preview_url(
        self, *, port: int | None = None, ttl: Duration | None = None
    ) -> PreviewLink:
        """Make a link that opens a private port in a browser.

        Anyone holding the link can use the app until it expires, and it cannot be revoked. A public
        sandbox answers with its plain URL, which does not expire. The link sets a cookie, so from
        code send ``traffic_access_token()`` instead.

        Args:
            port: A published port. Left out, the first.
            ttl: How long the link works, in whole seconds or as a ``timedelta``, no longer than the
                sandbox's deadline. Extending the sandbox later does not extend the link. Left out,
                the API's default.

        Returns:
            The link and when it expires.

        Raises:
            BadInputError: The port is not published.
        """
        return await preview_link(self, port, ttl)

    async def exec_token(self, *, expires_at: datetime | None = None) -> ExecToken:
        """Make a token that lets another program run commands in this sandbox, as root.

        Args:
            expires_at: When the token stops working, with a time zone. Left out, the API's default.

        Returns:
            The token, the address it works at and its expiry.
        """
        return await new_exec_token(self, expires_at)

    async def revoke_exec_tokens(self) -> None:
        """Revoke every command token of this sandbox.

        It takes a moment to reach the sandbox. Preview links keep working.
        """
        await self._core.http.send(operations.sandboxes_end_session(self.id))
        self._guest.front.forget()

    async def ssh_certificate(
        self, *, public_key: str, ttl: Duration | None = None
    ) -> SshCertificate:
        """Sign your SSH public key with a short-lived certificate for this sandbox.

        Args:
            public_key: The public half of your key, in OpenSSH's one-line form.
            ttl: How long the certificate is valid, in whole seconds or as a ``timedelta``. Left
                out, the API's default.

        Returns:
            The certificate, the user name to sign in as and its expiry.
        """
        return await sign_ssh_key(self, public_key, ttl)

    # Look.

    async def activity(self) -> Activity:
        """Ask whether the sandbox has been doing anything, which ``idle_ttl`` goes by.

        Returns:
            Whether it is active or idle, when it last did something and how old that measurement
            is.
        """
        answer = await self._core.http.send(operations.sandboxes_activity(self.id))
        freshness = answer.freshness_seconds
        return Activity(
            state=activity_state(answer.state),
            last_active_at=optional_moment(answer.last_active_at),
            eligible_at=optional_moment(answer.eligible_at),
            observed_at=optional_moment(answer.observed_at),
            freshness=None if freshness is None else span(freshness),
            stale_after=span(answer.stale_after_seconds),
        )

    # Jobs and their logs.

    @property
    def jobs(self) -> AsyncJobs:
        """Background jobs and terminals: commands that the sandbox keeps."""
        return AsyncJobs._from_sdk(self._guest, self._guest.engine.jobs)

    def logs(
        self,
        *,
        query: str | None = None,
        job: str | Strings | None = None,
        since: str | datetime | timedelta | None = None,
        until: str | datetime | timedelta | None = None,
        tail: int | None = None,
        limit: float | None = None,
        context: int | None = None,
        follow: bool = False,
        cursor: str | None = None,
        before: str | None = None,
        run: int | None = None,
        stream: Literal["stdout", "stderr", "both"] | None = None,
        all_scopes: bool = True,
        busy_timeout: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> AsyncLogs:
        """Read what the jobs wrote, as typed entries in time order.

        The output of ``exec`` and ``shell`` is not logged. Match on ``entry.type``.

        Args:
            query: Words, ``"phrases"``, ``/regex/``, ``field:value`` on JSON lines, ``OR`` and
                ``-x``. Left out, every line.
            job: A job's name, or its ID when it has none, or a list of them. Left out, every job.
            since: The earliest time, included: ``"15m"`` or a ``timedelta`` for that long ago, or
                a ``datetime`` or RFC 3339 string with its zone. Left out, from the oldest kept.
            until: The end time, not included, written as ``since`` is. Left out, up to now.
            tail: The newest this many lines. Left out, the sandbox chooses.
            limit: The most lines in all; ``math.inf`` for every line. Left out, the sandbox
                chooses.
            context: With ``query``, this many lines before and after each match. Left out, none.
            follow: Go on with new lines as they are written. Left out, stop at the last one.
            cursor: The ``cursor`` of an earlier read, to go on from it. Left out, a new read.
            before: The ``before`` of an earlier read, for what is older. Left out, the newest.
            run: One run of the job's name. Left out, every run.
            stream: ``"stdout"``, ``"stderr"`` or ``"both"``. Left out, both.
            all_scopes: The jobs of every scope. Left out, ``True``; ``False``, the default scope.
            busy_timeout: How long to wait while other searches run. Left out, the sandbox client's
                default; ``math.inf``: no limit.
            on_reconnecting: Called on each attempt to reconnect. Left out, nothing is.

        Returns:
            The entries, as a context manager and an iterator.

        Raises:
            InvalidQueryError: ``query`` cannot be read; ``at`` says where.
            SearchBusyError: Other searches ran for longer than ``busy_timeout``.

        Example:
            ```python
            async with sandbox.logs(query="level:error", since="15m") as logs:
                async for entry in logs:
                    if entry.type == "line":
                        print(entry.job, entry.line)
            ```
        """
        return open_logs(
            self._guest,
            query=query,
            job=job,
            run=run,
            stream=stream,
            since=since,
            until=until,
            tail=tail,
            limit=limit,
            context=context,
            follow=follow,
            all_scopes=all_scopes,
            cursor=cursor,
            before=before,
            busy_timeout=busy_timeout,
            on_reconnecting=on_reconnecting,
        )

    async def count_logs(
        self,
        *,
        start: datetime,
        end: datetime,
        calculations: builtins.list[LogCalculation] | tuple[LogCalculation, ...],
        query: str | None = None,
        breakdowns: Strings | None = None,
        granularity: Duration | None = None,
        cursor: str | None = None,
    ) -> LogCounts:
        """Count the live log lines of every job over time, or calculate over their fields.

        Args:
            start: The earliest moment, with a time zone.
            end: The moment to stop before, with a time zone.
            calculations: What to work out, at least one, such as ``LogCalculation("count")``.
            query: What a line must match. Left out, every line.
            breakdowns: Fields to count apart. Left out, one series for each calculation.
            granularity: The length of a bucket, in seconds or as a ``timedelta``. Left out, the
                sandbox chooses.
            cursor: The ``cursor`` of an answer that was not ``complete``. Left out, from the
                start.

        Returns:
            The buckets' start times and a series for each calculation and group.

        Raises:
            InvalidQueryError: ``query`` cannot be read; ``at`` says where.
        """
        return await count_live_logs(
            self._guest,
            start=start,
            end=end,
            calculations=calculations,
            query=query,
            breakdowns=breakdowns,
            granularity=granularity,
            cursor=cursor,
        )

    async def log_fields(self) -> tuple[LogField, ...]:
        """Say which fields the JSON log lines of every job carry, over all the logs kept.

        Returns:
            Each field with its type and commonest values.
        """
        return await live_log_fields(self._guest)

    @property
    def engine(self) -> AsyncEngine:
        """The client of the sandbox underneath (``beyond_execd``), already authorised.

        It is for what this package does not wrap. It is that package's own client: what it raises
        is its ``ExecdError``, not a ``BeyondError``, and its jobs and logs are of the default
        scope.
        """
        return self._guest.engine

    async def metrics(
        self,
        *,
        start: datetime,
        end: datetime,
        names: builtins.list[MetricName] | tuple[MetricName, ...] | None = None,
        granularity: Duration | None = None,
    ) -> Metrics:
        """Read its CPU, memory, disk and running time between two moments.

        Args:
            start: The earliest moment, with a time zone.
            end: The moment to stop before, with a time zone.
            names: Which metrics. An empty list is refused. Left out, every one.
            granularity: The length of a bucket, in whole seconds or as a ``timedelta``. Left out,
                the API chooses.

        Returns:
            The buckets' start times and the values of each metric.
        """
        if names is not None:
            check_filter("names", names)
        operation = operations.metrics_get(
            sandbox_id=self.id,
            start=rfc3339("start", start),
            end=rfc3339("end", end),
            granularity=None if granularity is None else whole_seconds("granularity", granularity),
            # Left out, the API answers with billing totals and none of these.
            names=",".join(METRIC_NAMES if names is None else names),
        )
        return metrics(await self._core.http.send(operation))

    def stored_logs(
        self,
        *,
        start: datetime | None = None,
        end: datetime | None = None,
        query: str | None = None,
        sources: Strings | None = None,
        execution_id: str | None = None,
        order: Order = "newest",
    ) -> AsyncStoredLogPager:
        """Search what Beyond keeps of this sandbox's logs.

        It is ``logs.search`` for this sandbox. Output of jobs is stored only on plans with log
        export.

        Args:
            start: The earliest moment, with a time zone. Left out, as far back as logs are kept.
            end: The moment to stop before, with a time zone. Left out, now.
            query: What a line must match. Left out, every line.
            sources: Which of ``"app"``, ``"lifecycle"`` and ``"platform"``. An empty list is
                refused. Left out, all.
            execution_id: Only the lines of one run. Left out, all.
            order: ``"newest"`` or ``"oldest"`` first. Left out, newest.

        Returns:
            A pager over the lines, whose pages say how far back the logs are kept.
        """
        return AsyncStoredLogs._from_sdk(self._core).search(
            sandbox_id=self.id,
            start=start,
            end=end,
            query=query,
            sources=sources,
            execution_id=execution_id,
            order=order,
        )

    def events(
        self, *, start: datetime, end: datetime, include_previous: bool = False
    ) -> AsyncPager[StatusEvent]:
        """List the sandbox's changes of state between two moments.

        Args:
            start: The earliest moment, with a time zone.
            end: The moment to stop before, with a time zone.
            include_previous: Also list the last change before ``start``, which says what state it
                was in then. Left out, off.

        Returns:
            A pager over the changes.
        """
        first, last = rfc3339("start", start), rfc3339("end", end)

        async def load(after: str | None, limit: int | None) -> Page[StatusEvent]:
            answer = await self._core.http.send(
                operations.instance_events_list(
                    sandbox_id=self.id,
                    start=first,
                    end=last,
                    include_previous=True if include_previous else None,
                    after=after,
                    limit=limit,
                )
            )
            return Page(
                tuple(
                    StatusEvent(
                        id=event.id,
                        instance_id=event.instance_id,
                        at=moment(event.timestamp),
                        type=event_type(event.type),
                        status=event.status,
                    )
                    for event in answer.data
                ),
                following(answer),
            )

        return paged(load)

    @property
    def env(self) -> AsyncSandboxEnv:
        """The sandbox's settings and secrets, to read and change."""
        state = self._state
        return AsyncSandboxEnv._from_sdk(
            self._core, self.id, app_id=state.app_id, tenant_id=state.tenant_id
        )

    @property
    def connections(self) -> AsyncSandboxConnections:
        """The linked accounts, such as GitHub, that this sandbox may use."""
        return AsyncSandboxConnections._from_sdk(self._core, self.id)


class AsyncOwnedSandbox(AsyncSandbox):
    """A sandbox this program created.

    Leaving its ``async with`` block deletes it, also when the block raises. What cannot be deleted
    is reported as a ``BeyondCleanupWarning``. Without a block, delete it with ``delete()``.
    """

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await delete_at_block_exit(self._core, (self,), error)


class AsyncForks(tuple[AsyncOwnedSandbox, ...]):
    """The copies a ``fork`` made, as a tuple of sandboxes.

    Leaving its ``async with`` block deletes them all. What cannot be deleted is reported as a
    ``BeyondCleanupWarning``.
    """

    _core: AsyncCore

    def __new__(cls, sandboxes: Iterable[AsyncOwnedSandbox], core: AsyncCore) -> Self:
        forks = super().__new__(cls, sandboxes)
        forks._core = core
        return forks

    def __getnewargs__(self) -> tuple[tuple[AsyncOwnedSandbox, ...], AsyncCore]:  # for ``copy``
        return (tuple(self), self._core)

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await delete_at_block_exit(self._core, self, error)
