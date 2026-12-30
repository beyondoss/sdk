"""What you pass to ``create``, ``fork`` and ``update``, and its spelling on the wire. No I/O."""

from __future__ import annotations

import math
import re
from hashlib import sha256
from typing import Final, Literal, NotRequired, TypeAlias, TypedDict

from msgspec import UNSET, UnsetType

from beyond_sdk._checks import Strings, is_list, known_fields, reject, string_fields
from beyond_sdk._generated.platform import OutboundPolicy, SandboxRepoInput
from beyond_sdk._models.times import Duration, duration, whole_seconds
from beyond_sdk.errors import OutboundEntryInvalidError

_FIRST = ("amber", "brisk", "calm", "eager", "lucid", "quiet", "swift", "bold")
_SECOND = (
    "otter",
    "heron",
    "maple",
    "comet",
    "delta",
    "falcon",
    "cedar",
    "harbor",
)


def readable_name(key: str) -> str:
    """A readable name, the same for the same idempotency key.

    Running a program again with its key sends the same request. Not with
    `env_vars`: they are encrypted afresh in each process.

    Returns:
        The name.
    """
    # A lone surrogate hashes as U+FFFD, as it does in TypeScript.
    text = key.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
    digest = sha256(text.encode()).digest()
    first = _FIRST[digest[0] % len(_FIRST)]
    second = _SECOND[digest[1] % len(_SECOND)]
    return f"{first}-{second}-{digest[2:6].hex()}"


Ports: TypeAlias = list[int] | tuple[int, ...]
"""A list or tuple of port numbers."""


class OutboundAll(TypedDict):
    """Let a sandbox connect everywhere, or nowhere.

    Attributes:
        mode: ``"allow_all"`` or ``"deny_all"``.
    """

    mode: Literal["allow_all", "deny_all"]


class OutboundList(TypedDict):
    """Let a sandbox connect to a list of addresses only.

    Port 25 is closed whatever the mode: send mail through a provider's API or another port.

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
    """A repository cloned from GitHub, Cursor Origin or code.storage into a new sandbox.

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


def connection_list(value: object, *, names: bool = False) -> list[str]:
    """Copy the requested names or IDs before the first await. The service owns the limits."""
    message = (
        "Pass connections as a list of workspace names."
        if names
        else "Pass connection_ids as a list of connection IDs."
    )
    if not is_list(value):
        reject(message)
    result: list[str] = []
    for item in value:
        if not isinstance(item, str) or not item:
            reject(message)
        result.append(item)
    return result


def port_list(name: str, value: object) -> list[int]:
    if is_list(value):
        found = [item for item in value if isinstance(item, int) and not isinstance(item, bool)]
        if len(found) == len(value):
            return found
    return reject(f"{name} must be a list or tuple of whole numbers.")


def lifetime(name: str, value: Duration | None) -> int | UnsetType | None:
    """``ttl`` and ``idle_ttl`` on the wire: left out, ``null`` for no limit, or whole seconds."""
    if value is None:
        return UNSET
    return None if duration(name, value) == math.inf else whole_seconds(name, value)


#: An IPv4 or IPv6 address, or a CIDR. The API judges it further.
_ADDRESS: Final = re.compile(
    r"([0-9]{1,3}(\.[0-9]{1,3}){3}|[0-9a-f]*:[0-9a-f:.]*)(/[0-9]{1,3})?", re.IGNORECASE
)


def outbound_policy(value: Outbound) -> OutboundPolicy:
    fields = known_fields("outbound", value, ("mode", "allow"))
    mode = fields.get("mode")
    if mode not in ("allow_all", "deny_all", "allow_list"):
        reject('outbound.mode must be "allow_all", "deny_all" or "allow_list".')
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
            reject("outbound.allow must be a list or tuple of IP addresses and CIDRs.")
        return OutboundPolicy(mode=value["mode"], allow=list(value["allow"]))
    if "allow" in fields:
        reject(f'outbound.allow goes only with mode "allow_list", not "{mode}".')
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
