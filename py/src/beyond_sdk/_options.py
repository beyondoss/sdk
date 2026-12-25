"""The options of ``create``, ``update`` and ``fork``: checks and wire spelling. No I/O."""

from __future__ import annotations

import math
import re
from collections.abc import Collection, Mapping
from typing import Final, Literal, NotRequired, TypeAlias, TypedDict

from msgspec import UNSET, UnsetType

from beyond_sdk._generated.platform import OutboundPolicy, SandboxRepoInput, SandboxVolumeInput
from beyond_sdk._guards import Strings, bad, is_list, is_mapping
from beyond_sdk._time import Duration, duration
from beyond_sdk.errors import OutboundEntryInvalidError


class VolumeByName(TypedDict):
    """A volume to mount, by name. It is made if the project has none of that name.

    Attributes:
        name: The volume's name.
        path: Where to mount it: absolute, not ``/``, and not under ``/proc``, ``/sys``, ``/dev`` or
            ``/run``.
    """

    name: str
    path: str


class VolumeById(TypedDict):
    """A volume to mount, by ID. It never makes one.

    Attributes:
        volume_id: The volume's ID.
        path: Where to mount it: absolute, not ``/``, and not under ``/proc``, ``/sys``, ``/dev`` or
            ``/run``.
    """

    volume_id: str
    path: str


#: A volume to mount. ``path`` is absolute, not ``/`` and not under /proc, /sys, /dev or /run. No
#: two volumes go at one path, or one inside another.
VolumeMount: TypeAlias = VolumeByName | VolumeById
"""A volume to mount. No two go at one path, or one inside another."""


Ports: TypeAlias = list[int] | tuple[int, ...]
"""A list or tuple of port numbers."""
VolumeMounts: TypeAlias = list[VolumeMount] | tuple[VolumeMount, ...]
"""A list or tuple of volumes to mount."""


class OutboundAll(TypedDict):
    """Let a sandbox connect everywhere, or nowhere.

    Attributes:
        mode: ``"allow_all"`` or ``"deny_all"``.
    """

    mode: Literal["allow_all", "deny_all"]


class OutboundList(TypedDict):
    """Let a sandbox connect to a list of addresses only.

    Attributes:
        mode: ``"allow_list"``.
        allow: IP addresses and CIDRs, not host names and not private ranges.
    """

    mode: Literal["allow_list"]
    allow: Strings


#: What code in the sandbox may connect to. A secret's ``allowed_hosts`` takes names, and its
#: requests work whatever this says.
Outbound: TypeAlias = OutboundAll | OutboundList
"""What a sandbox may connect to.

A secret's requests to its ``allowed_hosts`` work whatever it says.
"""


class RepoSpec(TypedDict):
    """A GitHub repository cloned into a new sandbox.

    Attributes:
        url: ``https://<host>/<owner>/<name>``.
        ref: A branch, tag or full commit sha. Left out, the default branch.
        path: Where to clone it. Left out, ``/workspace/<name>``.
        connection_id: Which connection to read it with, needed when two can.
    """

    url: str
    ref: NotRequired[str]
    path: NotRequired[str]
    connection_id: NotRequired[str]


def known_fields(what: str, value: object, known: Collection[str]) -> Mapping[object, object]:
    """``value`` as a dict with the known keys only: a misspelt one would do something else."""
    names = ", ".join(known)
    if not is_mapping(value):
        bad(f"{what} takes a dict with any of: {names}.")
    for key in value:
        if key not in known:
            bad(f"{what} does not know {key!r}. It takes: {names}.")
    return value


def string_fields(
    what: str,
    fields: Mapping[object, object],
    required: Collection[str],
    optional: Collection[str] = (),
) -> None:
    """A type checker would refuse these: a required string left out, or a value that is none."""
    for key in (*required, *(key for key in optional if key in fields)):
        if not isinstance(fields.get(key), str):
            bad(f"{what}.{key} must be a string.")


def check_list(name: str, value: object) -> None:
    """A ``str`` is refused too: it is a sequence of its letters."""
    if not is_list(value):
        bad(f"{name} must be a list or tuple, not {type(value).__name__}.")


def check_filter(name: str, value: object) -> None:
    """An empty list is refused too: the API would read it as no filter at all."""
    check_list(name, value)
    if not value:
        bad(f"{name} is an empty list. Leave it out for the default ones.")


def check_mapping(name: str, value: object) -> None:
    if not is_mapping(value):
        bad(f"{name} must be a dict, not {type(value).__name__}.")


def port_list(name: str, value: object) -> list[int]:
    if is_list(value):
        found = [item for item in value if isinstance(item, int) and not isinstance(item, bool)]
        if len(found) == len(value):
            return found
    return bad(f"{name} must be a list or tuple of whole numbers.")


def whole_seconds(name: str, value: Duration) -> int:
    seconds = duration(name, value, unlimited=False)
    if not math.isfinite(seconds) or not seconds.is_integer():
        bad(f"{name} must be a whole number of seconds, not {seconds}.")
    return int(seconds)


def lifetime(name: str, value: Duration | None) -> int | UnsetType | None:
    """``ttl`` and ``idle_ttl`` on the wire: left out, ``null`` for no limit, or whole seconds."""
    if value is None:
        return UNSET
    return None if duration(name, value) == math.inf else whole_seconds(name, value)


def _text(what: str, value: object) -> str:
    if not isinstance(value, str):
        bad(f"{what} must be a string.")
    return value


#: An IPv4 or IPv6 address, or a CIDR. The API judges it further.
_ADDRESS: Final = re.compile(
    r"([0-9]{1,3}(\.[0-9]{1,3}){3}|[0-9a-f]*:[0-9a-f:.]*)(/[0-9]{1,3})?", re.IGNORECASE
)


def outbound_policy(value: Outbound) -> OutboundPolicy:
    fields = known_fields("outbound", value, ("mode", "allow"))
    mode = fields.get("mode")
    if mode not in ("allow_all", "deny_all", "allow_list"):
        bad('outbound.mode must be "allow_all", "deny_all" or "allow_list".')
    allow = fields.get("allow")
    if is_list(allow):
        for entry in allow:
            if not isinstance(entry, str) or _ADDRESS.fullmatch(entry) is None:
                msg = (
                    f"outbound.allow takes IP addresses and CIDRs, not {entry!r}. For a host name,"
                    " give a secret an allowed_hosts."
                )
                raise OutboundEntryInvalidError(msg)
    if value["mode"] == "allow_list":
        if not is_list(allow):
            bad("outbound.allow must be a list or tuple of IP addresses and CIDRs.")
        return OutboundPolicy(mode=value["mode"], allow=list(value["allow"]))
    if "allow" in fields:
        bad(f'outbound.allow goes only with mode "allow_list", not "{mode}".')
    return OutboundPolicy(mode=value["mode"])


def repo_input(value: RepoSpec) -> SandboxRepoInput:
    fields = known_fields("repo", value, ("url", "ref", "path", "connection_id"))
    string_fields("repo", fields, ("url",), ("ref", "path", "connection_id"))
    return SandboxRepoInput(
        url=value["url"],
        ref=value.get("ref"),
        path=value.get("path"),
        connection_id=value.get("connection_id"),
    )


_SYSTEM: Final = ("/proc", "/sys", "/dev", "/run")


def _within(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder + "/")


def volume_inputs(volumes: object) -> list[SandboxVolumeInput]:
    """Only what the API's document states is refused here. The API judges the rest."""
    if not is_list(volumes):
        bad("volumes must be a list.")
    mounts: list[SandboxVolumeInput] = []
    for index, mount in enumerate(volumes):
        at = f"volumes[{index}]"
        fields = known_fields(at, mount, ("name", "volume_id", "path"))
        given = [key for key in ("name", "volume_id") if fields.get(key) is not None]
        if len(given) != 1 or not isinstance(fields[given[0]], str):
            bad(f"{at} takes exactly one of name and volume_id, as a string.")
        path = fields.get("path")
        if (
            not isinstance(path, str)
            or not path.startswith("/")
            or path == "/"
            or any(_within(path, folder) for folder in _SYSTEM)
        ):
            bad(f"{at}.path must be an absolute path, not / and not under {', '.join(_SYSTEM)}.")
        if any(_within(path, other.path) or _within(other.path, path) for other in mounts):
            bad(f"{at}.path: no two volumes can be at one path or one inside another.")
        source = _text(at, fields[given[0]])
        mounts.append(
            SandboxVolumeInput(path=path, name=source)
            if given[0] == "name"
            else SandboxVolumeInput(path=path, volume_id=source)
        )
    return mounts
