"""What the API says about a sandbox, as the SDK's results. No I/O."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal, TypeAlias, get_args
from urllib.parse import urlsplit

import msgspec

from beyond_sdk._generated.platform import LastFailure as WireFailure
from beyond_sdk._generated.platform import (
    MetricsResult,
    SandboxDetail,
)
from beyond_sdk._generated.platform import OutboundState as WireOutbound
from beyond_sdk._generated.platform import Sandbox as WireSandbox
from beyond_sdk._generated.platform import SandboxRepo as WireRepo
from beyond_sdk._generated.platform import SandboxSource as WireSource
from beyond_sdk._secret import Secret
from beyond_sdk._settings import Hidden
from beyond_sdk._time import moment, optional_moment, span
from beyond_sdk._words import (
    ACTIVITY_STATES,
    BROKERS,
    EVENT_TYPES,
    METRIC_UNITS,
    OPERATIONS,
    OUTBOUND_MODES,
    RESTORE_MODES,
    ActivityState,
    BrokeredSource,
    LifecycleOperation,
    MetricUnit,
    OutboundMode,
    RestoreMode,
    StatusEventType,
    known,
)
from beyond_sdk.errors import ProtocolError

LiveStatus: TypeAlias = Literal[
    "starting",
    "active",
    "degraded",
    "inactive",
    "paused",
    "stopping",
    "draining",
    "deleting",
    "deleted",
]
"""The status of a sandbox that has not failed."""
SandboxStatus: TypeAlias = LiveStatus | Literal["failed", "unknown"]
"""Any status of a sandbox."""

_LIVE: Final[dict[str, LiveStatus]] = {
    "created": "starting",
    "active": "active",
    "degraded": "degraded",
    "inactive": "inactive",
    "paused": "paused",
    "stopping": "stopping",
    "draining": "draining",
    "deleting": "deleting",
    "deleted": "deleted",
}


@dataclass(frozen=True, slots=True, kw_only=True)
class Brokered:
    """A secret or connection that a sandbox can use, and where. It holds no value.

    Attributes:
        source: Whether it is a secret or a connection.
        name: Its name.
        hosts: The hosts it is used for.
        connection_id: The connection, when it is one.
    """

    source: BrokeredSource
    name: str
    hosts: tuple[str, ...]
    connection_id: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class OutboundState:
    """The network rules in force.

    Attributes:
        mode: What the sandbox may connect to.
        allow: The addresses of an ``allow_list``.
        pending: The sandbox has not applied the rules yet.
        brokered: The secrets and connections that work whatever the rules say.
    """

    mode: OutboundMode
    allow: tuple[str, ...]
    pending: bool
    brokered: tuple[Brokered, ...]


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxVolume:
    """A volume that a sandbox mounts.

    Attributes:
        volume_id: The volume's ID.
        name: Its name, or ``None`` for a copy that nobody has named, which is deleted with the
            sandbox.
        path: Where it is mounted.
    """

    volume_id: str
    name: str | None
    path: str


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxRepo:
    """The repository that was cloned into a sandbox.

    Attributes:
        url: The repository.
        ref: What was asked for, or ``None`` for the default branch.
        path: Where it was cloned, or ``None``.
        connection_id: The connection it was read with.
    """

    url: str
    ref: str | None
    path: str | None
    connection_id: str


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxSource:
    """The snapshot a sandbox was started from.

    Attributes:
        snapshot_id: The snapshot.
        restored: ``"memory"``, or ``"filesystem"`` if the memory was not brought back. ``None``
            until it has booted.
    """

    snapshot_id: str
    restored: RestoreMode | None


@dataclass(frozen=True, slots=True, kw_only=True)
class LastFailure:
    """A change that the API accepted and the sandbox then refused or never did.

    Attributes:
        operation: Which change.
        message: Why, in words.
        at: When.
    """

    operation: LifecycleOperation
    message: str
    at: datetime


@dataclass(frozen=True, slots=True, kw_only=True)
class _SandboxFacts:
    """What every answer about a sandbox says of it."""

    app_id: str
    tenant_id: str
    created_at: datetime
    #: ``None``: no deadline.
    expires_at: datetime | None
    labels: Mapping[str, str]
    vcpus: int | None
    memory_mb: int | None
    http_ports: tuple[int, ...]
    #: ``None``: never deleted for being idle.
    idle_ttl: timedelta | None
    private_networking: bool
    public_traffic: bool
    outbound: OutboundState | None
    region: str | None
    #: ``None`` when this read did not say, as on a sandbox from ``list``: ``refresh()`` reads them.
    volumes: tuple[SandboxVolume, ...] | None
    repo: SandboxRepo | None
    source: SandboxSource | None
    #: Changes on every change to the sandbox. Pass as ``if_version``.
    version: int
    #: A size change waits for a restart.
    needs_restart: bool
    #: A change still in flight.
    pending_action: LifecycleOperation | None
    #: A change that got no answer. It may still happen.
    action_timed_out: bool
    last_failure: LastFailure | None


@dataclass(frozen=True, slots=True, kw_only=True)
class LiveState(_SandboxFacts):
    """A sandbox that has not failed.

    ``active`` includes one that was put to sleep for being idle: the next command wakes it.
    ``inactive`` means none of its virtual machines is up. A ``paused`` one wakes only with
    ``resume()``.

    Attributes:
        status: Where it is in its life.
        app_id: The project it is in.
        tenant_id: The workspace it is in.
        created_at: When it was made.
        expires_at: When it will be deleted, or ``None`` for no deadline.
        labels: Your keys and values.
        vcpus: The most CPUs it may use, or ``None`` if not said.
        memory_mb: The most memory in MiB, or ``None`` if not said.
        http_ports: The published ports.
        idle_ttl: How long it may be idle before it is deleted, or ``None``: never for that.
        private_networking: Whether your other sandboxes can reach it privately.
        public_traffic: Whether anyone can reach its ports.
        outbound: What it may connect to.
        region: Where it runs, or ``None`` if not said.
        volumes: What it mounts. ``None`` when this read did not say, as for a sandbox from
            ``list``.
        repo: The repository cloned into it, or ``None``.
        source: The snapshot it started from, or ``None``.
        version: Rises with every change to the sandbox. Pass it as ``if_version``.
        needs_restart: A new size waits for ``restart()``.
        pending_action: A change still going on, or ``None``.
        action_timed_out: A change got no answer in time. It may still happen.
        last_failure: The last change that failed, or ``None``.
    """

    status: LiveStatus


@dataclass(frozen=True, slots=True, kw_only=True)
class FailedState(_SandboxFacts):
    """A sandbox that failed. It stays until you delete it.

    Attributes:
        status: ``"failed"``.
        error_message: Why, in words.
    """

    status: Literal["failed"]
    error_message: str


@dataclass(frozen=True, slots=True, kw_only=True)
class UnknownState(_SandboxFacts):
    """A sandbox in a status that is newer than this SDK.

    Attributes:
        status: ``"unknown"``.
        api_status: The API's own word for it.
    """

    status: Literal["unknown"]
    api_status: str


SandboxState: TypeAlias = LiveState | FailedState | UnknownState
"""What is known of a sandbox. ``status`` tells which kind it is."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Activity:
    """Whether a sandbox has been doing anything.

    Attributes:
        state: Whether it is active or idle.
        last_active_at: When it last did something, or ``None`` if nothing was recorded.
        eligible_at: When ``idle_ttl`` could delete it, or ``None`` with none.
        observed_at: When it was last measured, or ``None`` if never.
        freshness: The time since ``observed_at``, or ``None``.
        stale_after: A measurement older than this is too old to go by.
    """

    state: ActivityState
    last_active_at: datetime | None
    eligible_at: datetime | None
    observed_at: datetime | None
    freshness: timedelta | None
    stale_after: timedelta


@dataclass(frozen=True, slots=True, kw_only=True)
class PreviewLink:
    """A browser link to a port.

    Anyone holding it can use the app until ``expires_at``, and it cannot be revoked.

    Attributes:
        url: The link.
        expires_at: When it stops working, or ``None`` for the plain URL of a public sandbox.
    """

    url: str
    expires_at: datetime | None


@dataclass(frozen=True, slots=True, kw_only=True)
class ExecToken:
    """A token that runs commands in one sandbox.

    Attributes:
        token: The token, which runs commands as root.
        exec_url: The address it works at.
        expires_at: When it stops working.
    """

    token: Secret
    exec_url: str
    expires_at: datetime


@dataclass(frozen=True, slots=True, kw_only=True)
class SshCertificate:
    """A short-lived certificate for your own SSH key.

    Attributes:
        certificate: The certificate, to save beside your private key.
        principal: The user name to sign in as.
        valid_until: When it stops working.
    """

    certificate: str
    principal: str
    valid_until: datetime


MetricName: TypeAlias = Literal[
    "running_seconds",
    "cpu_utilization",
    "cpu_utilization_max",
    "cpu_utilization_p95",
    "cpu_used_vcpus",
    "cpu_used_vcpus_max",
    "cpu_throttled_ratio",
    "memory_used_bytes",
    "memory_used_bytes_max",
    "memory_used_bytes_p95",
    "memory_pressure",
    "memory_max_bytes",
    "vcpus_max",
    "oom_kills",
    "disk_used_bytes",
    "disk_available_bytes",
    "disk_total_bytes",
]
"""A figure that ``sandbox.metrics`` can report."""


METRIC_NAMES: Final = tuple[MetricName, ...](get_args(MetricName))


@dataclass(frozen=True, slots=True, kw_only=True)
class Metric:
    """The values of one metric, one for each timestamp.

    Attributes:
        name: Which metric. ``"unknown"`` is one newer than this SDK.
        api_name: The API's own name for it.
        unit: What the values are counted in.
        values: The values, ``None`` where nothing was measured.
        total: The total over the whole span, or ``None`` for a metric that has none.
    """

    name: MetricName | Literal["unknown"]
    api_name: str
    unit: MetricUnit
    values: tuple[float | None, ...]
    total: float | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class Metrics:
    """Metrics of a sandbox over a span of time.

    Attributes:
        timestamps: The start of each bucket.
        metrics: One entry for each metric.
        clamped: The start you gave was older than what is kept, and the answer starts later.
    """

    timestamps: tuple[datetime, ...]
    metrics: tuple[Metric, ...]
    clamped: bool


@dataclass(frozen=True, slots=True, kw_only=True)
class StatusEvent:
    """One change in a sandbox's history.

    Attributes:
        id: The event's ID, unique only together with ``instance_id``.
        instance_id: The machine that reported it.
        at: When it happened.
        type: What happened. ``pause()`` is listed as ``sleep`` and ``resume()`` as ``wake``.
        status: The runtime's own word for the state after it, or ``None``.
    """

    id: str
    instance_id: str
    at: datetime
    type: StatusEventType
    status: str | None = None


def _outbound(wire: WireOutbound | None) -> OutboundState | None:
    if wire is None:
        return None
    return OutboundState(
        mode=known(wire.mode, OUTBOUND_MODES) or "unknown",
        allow=tuple(wire.allow),
        pending=wire.pending,
        brokered=tuple(
            Brokered(
                source=known(entry.source, BROKERS) or "unknown",
                name=entry.name,
                hosts=tuple(entry.hosts),
                connection_id=entry.connection_id,
            )
            for entry in wire.brokered or ()
        ),
    )


def _volumes(wire: WireSandbox | SandboxDetail) -> tuple[SandboxVolume, ...] | None:
    volumes = wire.volumes if isinstance(wire, SandboxDetail) else None
    if volumes is None:
        return None
    return tuple(SandboxVolume(volume_id=v.volume_id, name=v.name, path=v.path) for v in volumes)


def _repo(wire: WireRepo | None) -> SandboxRepo | None:
    if wire is None:
        return None
    return SandboxRepo(url=wire.url, ref=wire.ref, path=wire.path, connection_id=wire.connection_id)


def _source(wire: WireSource | None) -> SandboxSource | None:
    if wire is None:
        return None
    return SandboxSource(
        snapshot_id=wire.snapshot_id,
        # A kind of restore newer than this SDK is one it cannot name.
        restored=known(wire.restored or "", RESTORE_MODES),
    )


def _last_failure(wire: WireFailure | None) -> LastFailure | None:
    if wire is None:
        return None
    return LastFailure(
        operation=known(wire.operation, OPERATIONS) or "unknown",
        message=wire.message,
        at=moment(wire.at),
    )


def sandbox_state(wire: WireSandbox | SandboxDetail) -> SandboxState:
    idle = wire.idle_ttl_seconds
    facts = _SandboxFacts(
        app_id=wire.app_id,
        tenant_id=wire.tenant_id,
        created_at=moment(wire.created_at),
        expires_at=optional_moment(wire.expires_at),
        labels=dict(wire.labels),
        vcpus=wire.vcpus,
        memory_mb=wire.memory_mb,
        http_ports=tuple(wire.http_ports or ()),
        idle_ttl=None if idle is None else span(idle),
        private_networking=wire.private_networking is True,
        public_traffic=wire.public_traffic is True,
        outbound=_outbound(wire.outbound),
        region=wire.region,
        volumes=_volumes(wire),
        repo=_repo(wire.repo),
        source=_source(wire.source),
        version=wire.version,
        needs_restart=wire.resources_pending,
        pending_action=None
        if wire.pending_action is None
        else known(wire.pending_action, OPERATIONS) or "unknown",
        action_timed_out=wire.action_timed_out is True,
        last_failure=_last_failure(wire.last_failure),
    )
    shared = {name: getattr(facts, name) for name in _SandboxFacts.__slots__}
    if wire.status == "failed":
        return FailedState(status="failed", error_message=wire.error_message or "", **shared)
    live = _LIVE.get(wire.status)
    if live is None:
        return UnknownState(status="unknown", api_status=wire.status, **shared)
    return LiveState(status=live, **shared)


def metrics(wire: MetricsResult) -> Metrics:
    return Metrics(
        timestamps=tuple(moment(at) for at in wire.timestamps),
        metrics=tuple(
            Metric(
                name=known(m.name, METRIC_NAMES) or "unknown",
                api_name=m.name,
                unit=known(m.unit, METRIC_UNITS) or "unknown",
                values=tuple(m.values),
                total=m.total,
            )
            for m in wire.metrics
        ),
        clamped=wire.clamped,
    )


#: ``https://{id}-{port}.{edge domain}/``, and nothing else.
_EXEC_URL: Final = re.compile(
    r"https://([a-z0-9]+)-([1-9][0-9]{0,4})\.([a-z0-9-]+(?:\.[a-z0-9-]+)*)/"
)


def check_exec_url(
    sandbox_id: str,
    exec_url: str,
    *,
    own: str | None,
    preview_url: str | None,
    http_ports: tuple[int, ...],
) -> str:
    """Refuses an address that is not this sandbox's own, before a token is given out for it.

    The token's address has to be the one the sandbox itself reports (``own``), in the domain its
    preview URL is in.

    Returns:
        The address, unchanged.
    """
    found = _EXEC_URL.fullmatch(exec_url)
    try:
        preview = None if preview_url is None else urlsplit(preview_url).hostname
    except ValueError:
        preview = None
    if (
        found is None
        or exec_url != own
        or found[1] != sandbox_id
        or int(found[2]) > 65_535
        or int(found[2]) in http_ports
        or (preview is not None and preview[preview.find(".") + 1 :] != found[3])
    ):
        msg = (
            f"The command address for sandbox {sandbox_id} is not its own, "
            "so no token is sent there."
        )
        raise ProtocolError(msg)
    return exec_url


def hide_tokens(wire: SandboxDetail) -> SandboxDetail:
    """The answer with its traffic token shown as ``[redacted]`` wherever it is printed.

    That includes the locals of a traceback.

    Returns:
        A copy of the answer.
    """
    token = wire.traffic_access_token
    if token is None:
        return wire
    return msgspec.structs.replace(wire, traffic_access_token=Hidden(token))


def activity_state(word: str) -> ActivityState:
    return known(word, ACTIVITY_STATES) or "unknown"


def event_type(word: str) -> StatusEventType:
    return known(word, EVENT_TYPES) or "unknown"
