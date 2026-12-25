"""The options of ``create``, ``update`` and ``fork``: what is checked, and their spelling on the
wire. No I/O."""

from __future__ import annotations

import math
import re
from collections.abc import Collection, Mapping
from enum import Enum
from typing import Final, Literal, NotRequired, TypeAlias, TypedDict

from msgspec import UNSET, UnsetType

from ._generated.platform import OutboundPolicy, SandboxRepoInput, SandboxVolumeInput
from ._guards import Strings, bad, is_list, is_mapping
from ._time import Duration, duration
from .errors import OutboundEntryInvalidError


class Default(Enum):
    DEFAULT = "default"

    def __repr__(self) -> str:
        return "DEFAULT"


#: Left out, so the server's default. ``None`` means no limit, which is different.
DEFAULT: Final = Default.DEFAULT

Lifetime: TypeAlias = Duration | Literal[Default.DEFAULT] | None


class VolumeByName(TypedDict):
    """The app's volume of this name, made if there is none."""

    name: str
    path: str


class VolumeById(TypedDict):
    """A volume by its ID. Never makes one."""

    volume_id: str
    path: str


#: A volume to mount. ``path`` is absolute, not ``/`` and not under /proc, /sys, /dev or /run. No
#: two volumes go at one path, or one inside another.
VolumeMount: TypeAlias = VolumeByName | VolumeById


class OutboundAll(TypedDict):
    mode: Literal["allow_all", "deny_all"]


class OutboundList(TypedDict):
    mode: Literal["allow_list"]
    #: IP addresses and CIDRs, not host names.
    allow: Strings


#: What code in the sandbox may connect to. A secret's ``allowed_hosts`` takes names, and its
#: requests work whatever this says.
Outbound: TypeAlias = OutboundAll | OutboundList


class RepoSpec(TypedDict):
    """A GitHub repository cloned before ``create`` returns."""

    #: ``https://<host>/<owner>/<name>``.
    url: str
    #: Branch, tag or full commit sha.
    ref: NotRequired[str]
    #: Default ``/workspace/<name>``.
    path: NotRequired[str]
    #: Needed when two connections can reach it (``repo_connection_ambiguous``).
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
    bad(f"{name} must be a list or tuple of whole numbers.")


def whole_seconds(name: str, value: Duration) -> int:
    seconds = duration(name, value)
    if not math.isfinite(seconds) or not seconds.is_integer():
        bad(f"{name} must be a whole number of seconds, not {seconds}.")
    return int(seconds)


def lifetime(name: str, value: Lifetime) -> int | UnsetType | None:
    if value is None:
        return None
    return UNSET if value is DEFAULT else whole_seconds(name, value)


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
                raise OutboundEntryInvalidError(
                    f"outbound.allow takes IP addresses and CIDRs, not {entry!r}. For a host name,"
                    " give a secret an allowed_hosts."
                )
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


_MOST_VOLUMES: Final = 8
_SYSTEM: Final = ("/proc", "/sys", "/dev", "/run")


def _within(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder + "/")


def volume_inputs(volumes: object) -> list[SandboxVolumeInput]:
    """Only what the API's document states is refused here. The API judges the rest."""
    if not is_list(volumes):
        bad("volumes must be a list.")
    if len(volumes) > _MOST_VOLUMES:
        bad(f"volumes takes at most {_MOST_VOLUMES}.")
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
