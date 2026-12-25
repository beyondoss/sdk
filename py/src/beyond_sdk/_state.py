"""What the API says about a sandbox, as the SDK's results. No I/O."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal, TypeAlias, get_args
from urllib.parse import urlsplit

import msgspec

from ._generated.platform import (
    MetricsResult,
    SandboxDetail,
)
from ._generated.platform import OutboundState as WireOutbound
from ._generated.platform import Sandbox as WireSandbox
from ._secret import Secret
from ._settings import Hidden
from ._time import moment, optional_moment, span
from ._words import (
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
from .errors import ProtocolError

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
SandboxStatus: TypeAlias = LiveStatus | Literal["failed", "unknown"]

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
    """A secret or connection the sandbox can use, and where. No values."""

    source: BrokeredSource
    name: str
    hosts: tuple[str, ...]
    connection_id: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class OutboundState:
    """The network rules in force."""

    mode: OutboundMode
    allow: tuple[str, ...]
    #: True until the sandbox has applied the rules.
    pending: bool
    brokered: tuple[Brokered, ...]


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxVolume:
    """A volume a sandbox mounts."""

    volume_id: str
    #: ``None``: a copy that nobody has named. It is deleted with the sandbox.
    name: str | None
    path: str


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxRepo:
    url: str
    ref: str | None
    path: str | None
    connection_id: str


@dataclass(frozen=True, slots=True, kw_only=True)
class SandboxSource:
    snapshot_id: str
    #: ``memory``, or ``filesystem``: memory was not brought back. ``None`` until it has booted.
    restored: RestoreMode | None


@dataclass(frozen=True, slots=True, kw_only=True)
class LastFailure:
    """A change the API accepted and the sandbox then refused or never did."""

    operation: LifecycleOperation
    message: str
    at: datetime


@dataclass(frozen=True, slots=True, kw_only=True)
class _SandboxFacts:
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
    """``active`` includes a sandbox put to sleep for being idle: the next command wakes it.
    ``inactive``: none of its virtual machines is up. ``paused`` never wakes until ``resume()``.
    """

    status: LiveStatus


@dataclass(frozen=True, slots=True, kw_only=True)
class FailedState(_SandboxFacts):
    status: Literal["failed"]
    error_message: str


@dataclass(frozen=True, slots=True, kw_only=True)
class UnknownState(_SandboxFacts):
    """A status newer than this SDK."""

    status: Literal["unknown"]
    api_status: str


SandboxState: TypeAlias = LiveState | FailedState | UnknownState


@dataclass(frozen=True, slots=True, kw_only=True)
class Activity:
    """Whether the sandbox has been doing anything."""

    state: ActivityState
    #: ``None``: no activity was recorded.
    last_active_at: datetime | None
    #: When idle deletion could take it. ``None``: idle deletion is off.
    eligible_at: datetime | None
    #: ``None``: nothing was measured yet.
    observed_at: datetime | None
    #: Time since ``observed_at``. ``None``: nothing to count from.
    freshness: timedelta | None
    #: A measurement older than this is too old to go by.
    stale_after: timedelta


@dataclass(frozen=True, slots=True, kw_only=True)
class PreviewLink:
    """A browser link to a private port. Anyone holding it can use the app until ``expires_at``,
    and it cannot be revoked. A public sandbox answers with its public URL and no expiry.
    """

    url: str
    expires_at: datetime | None


@dataclass(frozen=True, slots=True, kw_only=True)
class ExecToken:
    """A command token for one sandbox."""

    #: Runs commands as root.
    token: Secret
    exec_url: str
    expires_at: datetime


@dataclass(frozen=True, slots=True, kw_only=True)
class SshCertificate:
    """A short-lived certificate for your own SSH key."""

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


METRIC_NAMES: Final = tuple[MetricName, ...](get_args(MetricName))


@dataclass(frozen=True, slots=True, kw_only=True)
class Metric:
    """One metric's values, one per timestamp."""

    #: ``unknown``: a metric newer than this SDK, which ``api_name`` names.
    name: MetricName | Literal["unknown"]
    api_name: str
    unit: MetricUnit
    #: ``None`` where nothing was measured.
    values: tuple[float | None, ...]
    total: float | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class Metrics:
    timestamps: tuple[datetime, ...]
    metrics: tuple[Metric, ...]
    #: The start was older than what is kept, and the answer starts later.
    clamped: bool


@dataclass(frozen=True, slots=True, kw_only=True)
class StatusEvent:
    """One change in a sandbox's history."""

    #: Unique only together with ``instance_id``.
    id: str
    #: The machine that reported it.
    instance_id: str
    at: datetime
    #: ``pause()`` is listed as ``sleep`` and ``resume()`` as ``wake``.
    type: StatusEventType
    #: The runtime's own word for the state.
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


def sandbox_state(wire: WireSandbox | SandboxDetail) -> SandboxState:
    repo, source, failure = wire.repo, wire.source, wire.last_failure
    volumes = wire.volumes if isinstance(wire, SandboxDetail) else None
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
        volumes=None
        if volumes is None
        else tuple(SandboxVolume(volume_id=v.volume_id, name=v.name, path=v.path) for v in volumes),
        repo=None
        if repo is None
        else SandboxRepo(
            url=repo.url, ref=repo.ref, path=repo.path, connection_id=repo.connection_id
        ),
        source=None
        if source is None
        else SandboxSource(
            snapshot_id=source.snapshot_id,
            # A kind of restore newer than this SDK is one it cannot name.
            restored=known(source.restored or "", RESTORE_MODES),
        ),
        version=wire.version,
        needs_restart=wire.resources_pending,
        pending_action=None
        if wire.pending_action is None
        else known(wire.pending_action, OPERATIONS) or "unknown",
        action_timed_out=wire.action_timed_out is True,
        last_failure=None
        if failure is None
        else LastFailure(
            operation=known(failure.operation, OPERATIONS) or "unknown",
            message=failure.message,
            at=moment(failure.at),
        ),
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
        raise ProtocolError(
            f"The command address for sandbox {sandbox_id} is not its own, so no token is sent there."
        )
    return exec_url


def hide_tokens(wire: SandboxDetail) -> SandboxDetail:
    """The traffic token shows as ``[redacted]`` wherever the answer is printed, as in the locals
    of a traceback.
    """
    token = wire.traffic_access_token
    if token is None:
        return wire
    return msgspec.structs.replace(wire, traffic_access_token=Hidden(token))


def activity_state(word: str) -> ActivityState:
    return known(word, ACTIVITY_STATES) or "unknown"


def event_type(word: str) -> StatusEventType:
    return known(word, EVENT_TYPES) or "unknown"
