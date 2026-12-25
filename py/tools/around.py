"""What the examples of the docstrings take from the code around them, for ``docstrings.py``."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import assert_never

from beyond_sdk import (
    AsyncBeyond,
    AsyncSandbox,
    AsyncTemplate,
    AsyncVolume,
    BuildState,
    EnvEntry,
    EnvVar,
    Outbound,
    SandboxState,
    SnapshotState,
    VolumeMount,
)

__all__ = [
    "UTC",
    "AsyncBeyond",
    "AsyncSandbox",
    "AsyncTemplate",
    "AsyncVolume",
    "VolumeMount",
    "api_key",
    "app_id",
    "datetime",
    "sandbox",
    "sandbox_id",
    "tenant_id",
    "timedelta",
]

api_key: str = ""
app_id: str = ""
sandbox_id: str = ""
tenant_id: str = ""
sandbox: AsyncSandbox


# Each union of the public types, matched to the end: a checker refuses a member that is left over.


def sandbox_state(state: SandboxState) -> None:
    match state.status:
        case "failed":
            print(state.error_message)
        case "unknown":
            print(state.api_status)
        case (
            "starting"
            | "active"
            | "degraded"
            | "inactive"
            | "paused"
            | "stopping"
            | "draining"
            | "deleting"
            | "deleted"
        ):
            print(state.status)
        case _:
            assert_never(state)


def snapshot_state(state: SnapshotState) -> None:
    match state.status:
        case "creating":
            print(state.status)
        case "ready":
            print(state.size_bytes)
        case "failed":
            print(state.error_message)
        case "unknown":
            print(state.api_status)
        case _:
            assert_never(state)


def build_state(state: BuildState) -> None:
    match state.status:
        case "building" | "capturing":
            print(state.status)
        case "ready":
            print(state.snapshot_id)
        case "failed":
            print(state.error_code)
        case "unknown":
            print(state.api_status)
        case _:
            assert_never(state)


def env_entry(entry: EnvEntry) -> None:
    match entry.secret:
        case True:
            print(entry.allowed_hosts)
        case False:
            print(entry.refs)
        case _:
            assert_never(entry)


def outbound(rules: Outbound) -> None:
    match rules["mode"]:
        case "allow_list":
            print(rules["allow"])
        case "allow_all" | "deny_all":
            print(rules["mode"])
        case _:
            assert_never(rules)


# ``EnvVar`` and ``VolumeMount`` have no tag: the key that is there tells them apart.


def env_var(variable: EnvVar) -> None:
    if "from" in variable:
        print(variable["from"])
    elif "allowed_hosts" in variable:
        print(variable["allowed_hosts"])
    elif "value" in variable:
        print(variable["value"])
    else:
        assert_never(variable)


def volume_mount(mount: VolumeMount) -> None:
    if "name" in mount:
        print(mount["name"])
    elif "volume_id" in mount:
        print(mount["volume_id"])
    else:
        assert_never(mount)
