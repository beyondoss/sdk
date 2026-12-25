"""A sandbox's metrics. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, TypeAlias, get_args

from beyond_sdk._generated.platform import MetricsResult
from beyond_sdk._literals import known
from beyond_sdk._models.times import moment

MetricUnit: TypeAlias = Literal[
    "count", "bytes", "microseconds", "hours", "gb_hours", "ratio", "seconds", "unknown"
]
"""What the values of a metric are counted in."""


METRIC_UNITS: Final = tuple[MetricUnit, ...](get_args(MetricUnit))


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
