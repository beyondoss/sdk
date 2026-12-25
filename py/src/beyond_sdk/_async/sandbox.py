"""A sandbox, and how to create, find and list them."""

from __future__ import annotations

import builtins
import uuid
from collections.abc import Callable, Iterable, Mapping, Sequence
from datetime import datetime
from functools import partial
from types import TracebackType
from typing import Final, Literal, Never, Self, TypeAlias, TypeVar, cast, overload

import msgspec
from msgspec import UNSET

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default import AsyncBound
from beyond_sdk._async.env import AsyncSandboxEnv, list_env, stored_secret
from beyond_sdk._async.logs import AsyncStoredLogPager, AsyncStoredLogs
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._async.sandbox_connections import AsyncSandboxConnections
from beyond_sdk._async.sealing import check_references, seal_once, with_current_key
from beyond_sdk._async.snapshots import AsyncSnapshot
from beyond_sdk._async.snapshotting import take_snapshot
from beyond_sdk._async.waiting import (
    AsyncCall,
    Cancel,
    Made,
    outlast,
    poll,
    send_keyed,
    settle,
    with_deadline,
)
from beyond_sdk._cleanup import CANCEL_LIMIT, warn_not_deleted
from beyond_sdk._env_rules import (
    EnvVars,
    Plan,
    PlannedFrom,
    PlannedSetting,
    next_generation,
    plan_vars,
)
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import (
    ForkResult,
    Operation,
    SandboxDetail,
    SandboxesCreateBody,
    SandboxesExecTokenBody,
    SandboxesForkBody,
    SandboxesIssueSshCertificateBody,
    SandboxesUpdateBody,
)
from beyond_sdk._generated.platform import Sandbox as WireSandbox
from beyond_sdk._guards import Strings, forget_frames, refuse_unknown, sentence
from beyond_sdk._io_async import AsyncPending, finishing, pending, together
from beyond_sdk._made import SdkMade
from beyond_sdk._name import readable_name
from beyond_sdk._options import (
    Outbound,
    Ports,
    RepoSpec,
    VolumeMounts,
    check_filter,
    check_mapping,
    lifetime,
    outbound_policy,
    port_list,
    repo_input,
    volume_inputs,
    whole_seconds,
)
from beyond_sdk._pages import Page, following
from beyond_sdk._seal import first_generation
from beyond_sdk._secret import Secret
from beyond_sdk._settings import Hidden
from beyond_sdk._spell import Spell
from beyond_sdk._state import (
    METRIC_NAMES,
    Activity,
    ExecToken,
    FailedState,
    MetricName,
    Metrics,
    PreviewLink,
    SandboxState,
    SshCertificate,
    StatusEvent,
    activity_state,
    check_exec_url,
    event_type,
    hide_tokens,
    metrics,
    sandbox_state,
)
from beyond_sdk._stored import Order, SnapshotMode, StartupSpec
from beyond_sdk._time import Duration, moment, optional_moment, rfc3339, span
from beyond_sdk._waiting import FOREVER, Deadline, Keyed, Known
from beyond_sdk._words import LifecycleOperation
from beyond_sdk.errors import (
    ActionRefusedError,
    ActionTimedOutError,
    AlreadyPublicError,
    BadInputError,
    BeyondError,
    ChangeNotAppliedError,
    ConflictError,
    ForkFailedError,
    NodeUnavailableError,
    NotFoundError,
    OutboundNotAppliedError,
    PortsNotAppliedError,
    PublicTrafficNotAppliedError,
    StartFailedError,
)

#: A status ``list`` can filter by.
ListStatus: TypeAlias = Literal[
    "starting",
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
"""A status that ``Sandbox.list`` can filter by."""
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
_Transition: TypeAlias = Literal["pause", "resume", "restart"]
_Read: TypeAlias = WireSandbox | SandboxDetail

#: On its way out: it will not start, and nothing will run there again.
_LEAVING = ("draining", "stopping", "deleting", "deleted")
#: A source that was not passed, which ``None`` is not: ``None`` is refused.
_LEFT_OUT: Final = cast("str", UNSET)

T = TypeVar("T")


async def _detail(
    core: AsyncCore, operation: Operation[SandboxDetail, Never], deadline: Deadline
) -> SandboxDetail:
    return hide_tokens(await core.http.send(operation, deadline=deadline))


async def _fork_answer(
    core: AsyncCore, operation: Operation[ForkResult, Never], deadline: Deadline
) -> ForkResult:
    found = await core.http.send(operation, deadline=deadline)
    return msgspec.structs.replace(found, sandboxes=[hide_tokens(c) for c in found.sandboxes])


def _reached(operation: _Transition, wire: _Read) -> bool:
    """Whether a ``pause`` or ``resume`` has nothing left to do."""
    if wire.pending_action is not None:
        return False
    if operation == "pause":
        return wire.status == "paused"
    return operation == "resume" and wire.status in ("active", "degraded", "inactive")


def _if_match(version: int | None) -> str | None:
    return None if version is None else f'"{version}"'


def _new_failure(
    wire: _Read, before: str | None, operations_: tuple[LifecycleOperation, ...]
) -> LifecycleOperation | None:
    """The operation of a failure the API recorded since ``before``."""
    failure = wire.last_failure
    if failure is None or failure.at == before:
        return None
    return next((each for each in operations_ if each == failure.operation), None)


def _failed_at(wire: _Read) -> str | None:
    return None if wire.last_failure is None else wire.last_failure.at


def _names_group(plan: Plan) -> bool:
    """Whether a variable is taken from a shared group, or built from one."""
    return any(
        isinstance(planned, PlannedFrom)
        or (
            isinstance(planned, PlannedSetting)
            and any(r.startswith("groups.") for r in planned.refs)
        )
        for planned in plan.values()
    )


async def _checked_app(
    core: AsyncCore, plan: Plan | None, app_id: str | None, deadline: Deadline
) -> str | None:
    """The project that a create names, once the variables' references are found good."""
    if plan is None:
        return app_id
    # The API looks a group up only in a project the create names.
    if app_id is None and _names_group(plan):
        app_id = await core.default_app(deadline)
    await check_references(
        core, plan, app_id=app_id, secret_named=lambda _: False, deadline=deadline
    )
    return app_id


def _refuse_gone(sandbox: AsyncSandbox) -> None:
    """Only a repeated key can answer a create with a sandbox that is already going away."""
    if sandbox.state.status in ("draining", "deleting", "deleted"):
        gone = StartFailedError(
            f"That idempotency_key made sandbox {sandbox.id}, which has since been deleted.",
            sandbox_id=sandbox.id,
        )
        gone.hint = "Create again with a new idempotency_key."
        raise gone


def _no_source(
    error: NotFoundError, spell: Spell, template: str | None, snapshot_id: str | None
) -> None:
    """The API says what was not found, not where to look for it."""
    if "snapshot" not in str(error):
        return
    if template is not None:
        better = NotFoundError(
            f'No template "{template}" with a ready build was found.',
            status=error.status,
            request_id=error.request_id,
        )
        better.hint = spell(
            "Check the name with Template.list(search=...) and app_id; a build of it must be ready."
        )
        raise better from error
    if snapshot_id is not None:
        error.hint = spell(
            "Find the snapshot with Snapshot.list(): a deleted or expired one stays gone."
        )


async def _delete_sandbox(
    core: AsyncCore, id: str, if_version: int | None, deadline: Deadline
) -> None:
    operation = operations.sandboxes_delete(id, if_match=_if_match(if_version))
    for attempt in range(3):
        try:
            await core.http.send(operation, deadline=deadline)
        except NotFoundError:
            return
        except ConflictError:
            # Its status changed under the delete: the API says to send it again.
            if attempt == 2:
                raise
        else:
            return


class AsyncSandbox(AsyncBound, SdkMade):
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

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: _Read, *, listed: bool = False) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._id = wire.id
        made._name = wire.name
        made._listed = listed
        made._traffic = None
        made._preview_url = None
        made._exec_url = None
        made._port_urls = {}
        made._state = sandbox_state(wire)
        made._absorb(wire)
        return made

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
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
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
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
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
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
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
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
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
        labels: Mapping[str, str] | None = None,
        vcpus: int | None = None,
        memory_mb: int | None = None,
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
            labels: Your own keys and values, to find it by with ``list``. Left out, none.
            vcpus: The most CPUs it may use, billed on use. Left out, the API's default.
            memory_mb: The most memory in MiB, billed on use. Left out, the API's default.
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
                ``traffic_access_token``.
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
            refuse_unknown("create", unknown)
            plan = None if env_vars is None else plan_vars(env_vars)
        except BaseException as error:
            forget_frames(error)  # theirs held the values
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
            repo=None if repo is None else repo_input(repo),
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
        keyed = Keyed(
            call=core.spell("Sandbox.create"),
            idempotency_key=key,
            sandbox_name=body.name,
            given=idempotency_key is not None,
        )
        return await cls._create(core, plan, body, keyed, wait_timeout)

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
            found = await _detail(core, operations.sandboxes_get(id), deadline)
            sandbox = AsyncSandbox._from_sdk(core, found)
            await sandbox._started(deadline, or_raise=False)
            return sandbox

        return await with_deadline(
            f"start of sandbox {id}", Known(core.spell, sandbox_ids=(id,)), deadline, work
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
            found = await core.http.send(
                operations.sandboxes_list(
                    label=pairs,
                    app_id=app_id,
                    snapshot_id=snapshot_id,
                    volume_id=volume_id,
                    name=name,
                    status=statuses,
                    after=after,
                    limit=limit,
                    sort_by="+created_at" if order == "oldest" else None,
                )
            )
            return Page(
                tuple(AsyncSandbox._from_sdk(core, item, listed=True) for item in found.data),
                following(found),
            )

        return paged(load)

    @classmethod
    async def _create(
        cls,
        core: AsyncCore,
        plan: Plan | None,
        body: SandboxesCreateBody,
        keyed: Keyed,
        wait_timeout: Duration | None,
    ) -> AsyncOwnedSandbox:
        key, named = keyed.idempotency_key, body.name
        known = Known(core.spell)  # until the API answers, only the name is known
        deadline = Deadline.for_wait(wait_timeout)

        def made_by(answer: SandboxDetail) -> tuple[Made, ...]:
            return (AsyncOwnedSandbox._from_sdk(core, answer)._as_made(),)

        cancel = Cancel(core, keyed, made_by)

        async def work() -> AsyncOwnedSandbox:
            app = await _checked_app(core, plan, body.app_id, deadline)

            async def attempt() -> SandboxDetail:
                sealed = (
                    None
                    if plan is None
                    else await seal_once(core, key, plan, first_generation, deadline)
                )
                operation = operations.sandboxes_create(
                    msgspec.structs.replace(body, app_id=app, env_vars=sealed),
                    idempotency_key=key,
                )
                send = partial(_detail, core, operation)
                return await send_keyed(
                    known, keyed, deadline, partial(cancel.request, send, deadline)
                )

            try:
                made = await with_current_key(core, attempt)
            except NotFoundError as error:
                _no_source(error, core.spell, body.template, body.snapshot_id)
                raise
            known.sandbox_ids = (made.id,)
            known.made = True
            sandbox = AsyncOwnedSandbox._from_sdk(core, made)
            cancel.answered(made)
            _refuse_gone(sandbox)
            await sandbox._started(deadline, or_raise=True)
            return sandbox

        return await with_deadline(f"start of sandbox {named}", known, deadline, work, cancel)

    # Reading and waiting.

    def _absorb(self, wire: _Read) -> None:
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

    async def _read(self, deadline: Deadline, *, hold: bool = False) -> SandboxDetail:
        """Reads the sandbox. ``hold`` waits server-side while it is starting."""
        wire = await _detail(
            self._core,
            operations.sandboxes_get(self.id, wait="active" if hold else None),
            deadline,
        )
        self._listed = False
        self._absorb(wire)
        return wire

    async def _started(
        self, deadline: Deadline, *, or_raise: bool, advice: str | None = None
    ) -> None:
        """Waits out ``starting``.

        With ``or_raise``, anything but a running sandbox is ``StartFailedError``, ending in
        ``advice``.
        """
        await settle(
            deadline,
            lambda: self._state.status == "starting" or self._listed,
            partial(self._read, deadline),
        )
        if not or_raise:
            return
        state = self._state
        if isinstance(state, FailedState):
            if advice is None:
                delete = self._core.spell("Sandbox.delete_by_id")
                advice = f'It still exists: delete it with {delete}("{self.id}").'
            failure = sentence(str(state.error_message))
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
        await self._read(FOREVER)
        return self._state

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
        await self._transition("pause", if_version, wait_timeout)

    async def resume(
        self, *, if_version: int | None = None, wait_timeout: Duration | None = None
    ) -> None:
        """Wake a paused sandbox and return once it is ``active``.

        If its memory could not be saved, it starts from its files and running programs are gone.
        The API does not say which of the two happened.

        Args:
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
        await self._transition("resume", if_version, wait_timeout)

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
            idempotency_key: The same key does not restart a second time. Left out, a new key.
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
        await self._transition("restart", if_version, wait_timeout, idempotency_key)

    async def _transition(
        self,
        operation: _Transition,
        if_version: int | None,
        wait_timeout: Duration | None,
        idempotency_key: str | None = None,
    ) -> None:
        deadline = Deadline.for_wait(wait_timeout)
        known = Known(self._core.spell, sandbox_ids=(self.id,))
        await with_deadline(
            f"{operation} of sandbox {self.id}",
            known,
            deadline,
            partial(self._change_status, operation, deadline, known, if_version, idempotency_key),
        )

    def _sender(
        self,
        operation: _Transition,
        deadline: Deadline,
        known: Known,
        if_version: int | None,
        idempotency_key: str | None,
    ) -> AsyncCall[WireSandbox]:
        match = _if_match(if_version)
        keyed: Keyed | None = None
        if operation == "pause":
            request = operations.sandboxes_pause(self.id, if_match=match)
        elif operation == "resume":
            request = operations.sandboxes_resume(self.id, if_match=match)
        else:
            # One key for the call, however often it has to be sent.
            keyed = Keyed(
                call="sandbox.restart",
                idempotency_key=str(uuid.uuid4()) if idempotency_key is None else idempotency_key,
                given=idempotency_key is not None,
            )
            request = operations.sandboxes_restart(
                self.id, idempotency_key=keyed.idempotency_key, if_match=match
            )

        async def send() -> WireSandbox:
            return await self._core.http.send(request, deadline=deadline)

        if keyed is None:
            return send
        return partial(send_keyed, known, keyed, deadline, send)

    async def _request(
        self,
        operation: _Transition,
        deadline: Deadline,
        known: Known,
        send: AsyncCall[WireSandbox],
    ) -> _Read | None:
        """The API's answer to the change, or None when there is nothing to do.

        A pause or resume already on its way is this call's too: they are states. A restart is an
        event.

        Returns:
            What the API answered, or ``None``.
        """
        read = partial(self._read, deadline)
        resent = False
        while True:
            try:
                return await send()
            except ConflictError:
                # Already there, or already on the way, is not a failure.
                now = await outlast(deadline, read)
                if _reached(operation, now):
                    return None
                if operation != "restart":
                    if now.pending_action != operation:
                        raise
                    return now
                if now.pending_action is None:
                    # What refused it may have ended before the read: once more.
                    if resent:
                        raise
                    resent = True
                    continue
                # A timed-out restart may be replaced: the API has just said no.
                if now.pending_action != "restart" or now.action_timed_out is True:
                    raise
            resent = False
            known.change = "waiting_to_send"

            async def ended() -> bool:
                now = await outlast(deadline, read)
                return now.pending_action != "restart" or now.action_timed_out is True

            await poll(deadline, ended)

    async def _change_status(
        self,
        operation: _Transition,
        deadline: Deadline,
        known: Known,
        if_version: int | None,
        idempotency_key: str | None,
    ) -> None:
        send = self._sender(operation, deadline, known, if_version, idempotency_key)
        accepted = await self._request(operation, deadline, known, send)
        if accepted is None:
            return
        # Its answer came: what fails from here is the waiting.
        known.lost = None
        known.change = "accepted"
        before = _failed_at(accepted)
        what = f"{operation} of sandbox {self.id}"

        async def done() -> bool:
            now = await outlast(deadline, partial(self._read, deadline))
            # While it is pending, a ``last_failure`` of its own only says that the node is being
            # asked again. What it came to replaces that.
            if now.pending_action == operation and now.action_timed_out is not True:
                return False
            if _new_failure(now, before, (operation,)) and now.last_failure is not None:
                raise ActionRefusedError(now.last_failure.message, operation=operation)
            if now.action_timed_out is True:
                msg = f"The {what} got no confirmation in time."
                raise ActionTimedOutError(msg, operation=operation)
            if operation == "restart":
                await self._started(deadline, or_raise=True)
                return True
            if _reached(operation, now):
                return True
            if operation == "resume" and now.status == "failed":
                await self._started(deadline, or_raise=True)
            msg = f"The {what} did not happen: the sandbox is {self._state.status}."
            raise ActionRefusedError(
                msg,
                operation=operation,
            )

        await poll(deadline, done)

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
        given: tuple[tuple[str, object], ...] = (
            ("labels", labels),
            ("vcpus", vcpus),
            ("memory_mb", memory_mb),
            ("http_ports", http_ports),
            ("public_traffic", public_traffic),
            ("outbound", outbound),
            ("ttl", ttl),
            ("idle_ttl", idle_ttl),
        )
        saved = tuple(name for name, value in given if value is not None)
        deadline = Deadline.for_wait(None)
        known = Known(self._core.spell, sandbox_ids=(self.id,))
        await with_deadline(
            f"update of sandbox {self.id}",
            known,
            deadline,
            partial(self._update, body, saved, if_version, deadline, known),
        )
        return self._state

    async def _update(
        self,
        body: SandboxesUpdateBody,
        saved: tuple[str, ...],
        if_version: int | None,
        deadline: Deadline,
        known: Known,
    ) -> None:
        limits = body.outbound is not None

        def unfinished(wire: _Read) -> bool:
            return wire.pending_action == "resize" or (
                limits
                and wire.outbound is not None
                and wire.outbound.pending
                and wire.status in ("active", "degraded")
            )

        operation = operations.sandboxes_update(self.id, body, if_match=_if_match(if_version))
        try:
            accepted = await _detail(self._core, operation, deadline)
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
        self._absorb(accepted)
        known.change = "accepted"
        before = _failed_at(accepted)
        if not unfinished(accepted):
            return

        async def done() -> bool:
            now = await outlast(deadline, partial(self._read, deadline))
            failed = _new_failure(now, before, ("resize", "outbound_push"))
            if failed is not None and now.last_failure is not None:
                raise ActionRefusedError(now.last_failure.message, operation=failed)
            if now.action_timed_out is True:
                msg = f"The update of sandbox {self.id} got no confirmation in time."
                raise ActionTimedOutError(
                    msg,
                    operation="outbound_push" if limits else "resize",
                )
            return not unfinished(now)

        await poll(deadline, done)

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
        await self._delete(if_version, FOREVER)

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
        await _delete_sandbox(cls._client(), id, if_version, FOREVER)

    async def _delete(self, if_version: int | None, deadline: Deadline) -> None:
        await _delete_sandbox(self._core, self.id, if_version, deadline)

    def _as_made(self) -> Made:
        """For cleaning up: how to tell whether to delete it, and how to."""
        return Made(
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
            env_vars: Variables as for ``create``; a name replaces this sandbox's. Left out, none
                change.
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
            refuse_unknown("fork", unknown)
            plan = None if env_vars is None else plan_vars(env_vars)
        except BaseException as error:
            forget_frames(error)  # theirs held the values
            raise
        finally:
            env_vars = None
        if labels is not None:
            check_mapping("labels", labels)
        return await self._fork(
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
            idempotency_key,
            wait_timeout,
        )

    async def _fork(
        self,
        plan: Plan | None,
        body: SandboxesForkBody,
        idempotency_key: str | None,
        wait_timeout: Duration | None,
    ) -> AsyncForks:
        core = self._core
        key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
        keyed = Keyed(call="sandbox.fork", idempotency_key=key, given=idempotency_key is not None)
        known = Known(core.spell)
        deadline = Deadline.for_wait(wait_timeout)

        def made_by(answer: ForkResult) -> tuple[Made, ...]:
            return tuple(
                AsyncOwnedSandbox._from_sdk(core, child)._as_made() for child in answer.sandboxes
            )

        cancel = Cancel(core, keyed, made_by)

        async def work() -> AsyncForks:
            generation_of = await self._generations(plan, deadline)

            async def attempt() -> ForkResult:
                sealed = (
                    None
                    if plan is None
                    else await seal_once(core, key, plan, generation_of, deadline)
                )
                operation = operations.sandboxes_fork(
                    self.id, msgspec.structs.replace(body, env_vars=sealed), idempotency_key=key
                )
                send = partial(_fork_answer, core, operation)
                return await send_keyed(
                    known, keyed, deadline, partial(cancel.request, send, deadline)
                )

            made = await with_current_key(core, attempt)
            known.sandbox_ids = tuple(child.id for child in made.sandboxes)
            known.snapshot_id = made.snapshot_id
            known.made = True
            children = tuple(AsyncOwnedSandbox._from_sdk(core, child) for child in made.sandboxes)
            cancel.answered(made)
            await self._all_started(children, made.snapshot_id, deadline)
            if not children:
                msg = "The fork made no sandbox."
                raise ForkFailedError(msg, sandbox_id=self.id)
            return AsyncForks(children, self._core)

        return await with_deadline(f"fork of sandbox {self.id}", known, deadline, work, cancel)

    async def _generations(self, plan: Plan | None, deadline: Deadline) -> Callable[[str], int]:
        """The generation that each variable of a fork is sealed for.

        The plan's references are checked against this sandbox's variables on the way.

        Returns:
            The generation, by the variable's name.
        """
        if plan is None:
            return first_generation
        source = await list_env(self._core, self.id, deadline)
        await check_references(
            self._core,
            plan,
            app_id=self._state.app_id,
            secret_named=partial(stored_secret, source),
            deadline=deadline,
        )
        # A child's variable replaces the source's, one generation on.
        return partial(next_generation, source.vars)

    async def _all_started(
        self, children: Sequence[AsyncOwnedSandbox], snapshot_id: str, deadline: Deadline
    ) -> None:
        """Waits for every copy. One that will never run takes the others with it."""
        # No advice to keep a child: a failed fork deletes them.
        results = await together(
            [partial(c._started, deadline, or_raise=True, advice="") for c in children]
        )
        for child, result in zip(children, results, strict=True):
            if isinstance(result, StartFailedError | NotFoundError):
                state = child.state
                otherwise = state.error_message if isinstance(state, FailedState) else str(result)
                await self._abandon(children, snapshot_id, child.id, otherwise, result)
        for result in results:
            if result is not None:
                raise result

    async def _abandon(
        self,
        children: Sequence[AsyncOwnedSandbox],
        snapshot_id: str,
        failed: str,
        otherwise: str,
        cause: BeyondError,
    ) -> Never:
        """A child will never run: deletes them all and says why."""
        # A failed copy is only told by its snapshot. Not finding out must not change what
        # happens to the children.
        reason = otherwise
        try:
            snapshot = await self._core.http.send(operations.snapshots_get(snapshot_id))
            if snapshot.status == "failed" and snapshot.error_message is not None:
                reason = snapshot.error_message
        except BeyondError:
            pass
        results = await together([child.delete for child in children])
        left = tuple(c.id for c, r in zip(children, results, strict=True) if r is not None)
        delete = self._core.spell("Sandbox.delete_by_id")
        remaining = (
            f" These could not be deleted: {', '.join(left)}. Delete each with {delete}(id)."
            if left
            else ""
        )
        message = f"The fork failed: {sentence(reason)}{remaining}"
        error = ForkFailedError(message, sandbox_id=failed)
        error.sandbox_ids = left
        raise error from cause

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
                Left out, a new key.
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

    def _loaded(self) -> None:
        if self._listed:
            error = BadInputError(f"A listed sandbox has no URLs or traffic token: {self.id}.")
            error.hint = "Call refresh() on it first."
            raise error

    def url(self, port: int | None = None) -> str | None:
        """Give the public address of a published port.

        A request to a port that is not public needs the header ``Beyond-Traffic-Access-Token`` with
        ``traffic_access_token``.

        Args:
            port: One of ``state.http_ports``. Left out, the first of them.

        Returns:
            The URL, or ``None`` if that port is not published.
        """
        self._loaded()
        ports = self._state.http_ports
        wanted = port if port is not None else (ports[0] if ports else None)
        if wanted is None or wanted not in ports:
            return None
        if wanted == ports[0]:
            return self._preview_url
        return self._port_urls.get(str(wanted))

    @property
    def traffic_access_token(self) -> Secret | None:
        """The token that reaches a private port from code, or ``None`` for a public sandbox.

        Send it as the ``Beyond-Traffic-Access-Token`` header. It lasts as long as the sandbox and
        cannot be revoked: if it leaks, delete the sandbox.
        """
        self._loaded()
        return self._traffic

    async def preview_url(
        self, *, port: int | None = None, ttl: Duration | None = None
    ) -> PreviewLink:
        """Make a link that opens a private port in a browser.

        Anyone holding the link can use the app until it expires, and it cannot be revoked. A public
        sandbox answers with its plain URL, which does not expire. The link sets a cookie, so from
        code send ``traffic_access_token`` instead.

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
        seconds = None if ttl is None else whole_seconds("ttl", ttl)
        operation = operations.sandboxes_preview_token(self.id, port=port, ttl_seconds=seconds)
        try:
            found = await self._core.http.send(operation)
        except BadInputError as error:
            if port is None:
                raise
            await self._read(FOREVER)
            ports = self._state.http_ports
            if port in ports:
                raise
            published = ", ".join(map(str, ports)) if ports else "none"
            better = BadInputError(
                f"Port {port} is not published. Published: {published}.",
                status=error.status,
                request_id=error.request_id,
            )
            better.hint = f"Publish it with update(http_ports={[*ports, port]}) first."
            raise better from error
        except AlreadyPublicError:
            await self._read(FOREVER)
            url = self.url(port)
            if url is None:
                raise
            return PreviewLink(url=url, expires_at=None)
        return PreviewLink(url=found.url, expires_at=optional_moment(found.expires_at))

    async def exec_token(self, *, expires_at: datetime | None = None) -> ExecToken:
        """Make a token that lets another program run commands in this sandbox, as root.

        Args:
            expires_at: When the token stops working, with a time zone. Left out, the API's default.

        Returns:
            The token, the address it works at and its expiry.
        """
        body = SandboxesExecTokenBody(
            expires_at=None if expires_at is None else rfc3339("expires_at", expires_at)
        )
        if self._listed or self._exec_url is None:
            await self._read(FOREVER)
        found = await self._core.http.send(operations.sandboxes_exec_token(self.id, body))
        token = Secret(found.token)
        found = msgspec.structs.replace(found, token=Hidden(found.token))
        url = check_exec_url(
            self.id,
            found.exec_url,
            own=self._exec_url,
            preview_url=self._preview_url,
            http_ports=self._state.http_ports,
        )
        return ExecToken(token=token, exec_url=url, expires_at=moment(found.expires_at))

    async def revoke_exec_tokens(self) -> None:
        """Revoke every command token of this sandbox.

        It takes a moment to reach the sandbox. Preview links keep working.
        """
        await self._core.http.send(operations.sandboxes_end_session(self.id))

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
        body = SandboxesIssueSshCertificateBody(
            public_key=public_key,
            ttl_seconds=None if ttl is None else whole_seconds("ttl", ttl),
        )
        found = await self._core.http.send(
            operations.sandboxes_issue_ssh_certificate(self.id, body)
        )
        return SshCertificate(
            certificate=found.certificate,
            principal=found.principal,
            valid_until=moment(found.valid_until),
        )

    # Look.

    async def activity(self) -> Activity:
        """Ask whether the sandbox has been doing anything, which ``idle_ttl`` goes by.

        Returns:
            Whether it is active or idle, when it last did something and how old that measurement
            is.
        """
        found = await self._core.http.send(operations.sandboxes_activity(self.id))
        freshness = found.freshness_seconds
        return Activity(
            state=activity_state(found.state),
            last_active_at=optional_moment(found.last_active_at),
            eligible_at=optional_moment(found.eligible_at),
            observed_at=optional_moment(found.observed_at),
            freshness=None if freshness is None else span(freshness),
            stale_after=span(found.stale_after_seconds),
        )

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
            found = await self._core.http.send(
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
                    for event in found.data
                ),
                following(found),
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


async def _leave(
    core: AsyncCore, sandboxes: Sequence[AsyncOwnedSandbox], block: BaseException | None
) -> None:
    """The delete at the end of a block, which ``block`` ended.

    No time limit or interruption, Ctrl-C included, cuts it off: it has ``CANCEL_LIMIT``, and
    what is left is a ``BeyondCleanupWarning``.
    """
    left = {sandbox.id: sandbox for sandbox in sandboxes}
    failed: builtins.list[Exception] = []
    deadline = Deadline(CANCEL_LIMIT)

    async def remove(sandbox: AsyncOwnedSandbox) -> None:
        await _delete_sandbox(core, sandbox.id, None, deadline)
        del left[sandbox.id]

    async def work() -> None:
        results = await together([partial(remove, sandbox) for sandbox in list(left.values())])
        failed[:] = [result for result in results if result is not None]

    try:
        held = await finishing(work)
    finally:
        if left:
            warn_not_deleted(core.spell, list(left))
    if held is not None:
        raise held
    # An interrupt that ended the block is what the caller gets.
    if failed and (block is None or isinstance(block, Exception)):
        raise failed[0]


class AsyncOwnedSandbox(AsyncSandbox):
    """A sandbox this program created.

    Leaving its ``async with`` block deletes it, also when the block raises. What cannot be deleted
    is reported as a ``BeyondCleanupWarning``. Without a block, delete it with ``delete()``.
    """

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await _leave(self._core, (self,), error)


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
        kind: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await _leave(self._core, self, error)
