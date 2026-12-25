"""The key secrets are encrypted to, and the check that it has not been swapped.

The workspace they are sealed for is checked with it. Decisions only: the caller asks the API and
reads and writes the file.

With `node_key`, only that key is used, and the workspace is checked only
against `tenant_id`. Without it, the whole key and the workspace seen first for
an API address and `tenant_id` are remembered in a file, and another of either
is refused. Where no file can be kept, they are remembered by the client only:
nothing checks the first answer.

The caller, for each answer of `GET /v1/node-key`:

1. `expected_key(node_key)` before asking, then `check_answer`.
2. With an expected key: `check_expected`, and nothing is remembered.
3. Without: `path = pin_path(...)`; `known` is what the file holds (`parse_pin`,
   after `check_pin_owner`), or None when there is no file or no path. With a
   path, `write = pin_to_write(...)`; when it is not None, `known` becomes what
   the file holds after writing (None when it could not be saved). Then
   `seen = check_pin(...)`, which the client keeps for the next answer.

The file and TypeScript's are the same one, so its name and bytes match.
"""

import json
import stat
from base64 import b64decode, b64encode
from collections.abc import Mapping
from dataclasses import dataclass
from hashlib import sha256
from ipaddress import IPv6Address
from pathlib import PurePath
from typing import Literal, Never, TypeAlias
from urllib.parse import urlsplit

from beyond_sdk._checks import is_mapping
from beyond_sdk._sealing.seal import NodeKey, key_id_of
from beyond_sdk.errors import BadInputError, NodeKeyChangedError, ProtocolError


@dataclass(frozen=True, slots=True)
class Pin:
    """What is remembered: the whole key and the workspace it was offered for."""

    public_key: str
    tenant_id: str


Write: TypeAlias = Literal["create", "replace"]


def _public_key_bytes(text: str) -> bytes | None:
    """The 32 bytes of an X25519 public key in standard base64, or nothing."""
    try:
        decoded = b64decode(text, validate=True)
    except ValueError:
        return None
    if len(decoded) != 32 or b64encode(decoded).decode("ascii") != text:
        return None
    return decoded


def expected_key(node_key: str | None) -> str | None:
    """The key the caller named. Set but unusable is an error, not "none"."""
    if node_key is not None and _public_key_bytes(node_key) is None:
        msg = (
            "node_key (or BEYOND_NODE_KEY) is not a public key: use the whole"
            " public_key of GET /v1/node-key, base64."
        )
        raise BadInputError(msg)
    return node_key


def check_answer(answer: object, tenant_id: str | None) -> tuple[NodeKey, Pin]:
    """The key in an answer of `GET /v1/node-key`, when it holds together."""
    fields: Mapping[object, object] = answer if is_mapping(answer) else {}
    offered = fields.get("public_key")
    public_key = _public_key_bytes(offered) if isinstance(offered, str) else None
    workspace = fields.get("tenant_id")
    if (
        not isinstance(offered, str)
        or public_key is None
        or not isinstance(workspace, str)
        or not workspace
        or key_id_of(public_key) != fields.get("key_id")
    ):
        msg = "GET /v1/node-key did not answer with a key, its matching id and a workspace."
        raise ProtocolError(msg)
    if tenant_id is not None and tenant_id != workspace:
        msg = (
            "GET /v1/node-key answered for another workspace than tenant_id, so nothing was sealed."
        )
        raise ProtocolError(msg)
    key = NodeKey(key_id_of(public_key), public_key, workspace)
    return key, Pin(offered, workspace)


def _changed(
    expected_public_key: str,
    expected_tenant_id: str | None,
    offered: Pin,
    *,
    named: bool,
) -> Never:
    key = expected_public_key != offered.public_key
    workspace = expected_tenant_id is not None and expected_tenant_id != offered.tenant_id
    if key and workspace:
        what = "offers a different encryption key, for a different workspace,"
    elif key:
        what = "offers a different encryption key"
    else:
        what = "answers for a different workspace"
    first = (
        "If you use more than one workspace, pass tenant_id: each then has its own remembered key. "
        if workspace and not named
        else ""
    )
    msg = (
        f"{first}The API {what} from what was expected, so nothing was sealed or"
        " sent. If you expected this, pass the new key as node_key, or"
        " accept_new_node_key to replace a remembered one. If not, someone may be"
        " redirecting your secrets."
    )
    raise NodeKeyChangedError(
        msg,
        expected_key=expected_public_key,
        offered_key=offered.public_key,
        expected_tenant_id=expected_tenant_id,
        offered_tenant_id=offered.tenant_id,
    )


def check_expected(expected: str, offered: Pin, tenant_id: str | None) -> None:
    """With a named key, that key and no other."""
    if offered.public_key != expected:
        _changed(expected, tenant_id, offered, named=tenant_id is not None)


def pin_address(address: str) -> str:
    """``address`` in the one spelling that TypeScript writes too, so that it has one file.

    A default port is left out, and an IPv6 host is in its short form.

    Returns:
        The address in that spelling.
    """
    parts = urlsplit(address)
    host = parts.netloc.removesuffix({"https": ":443", "http": ":80"}.get(parts.scheme, ""))
    literal = host[host.find("[") + 1 : host.find("]")] if "[" in host else ""
    try:
        number = IPv6Address(literal)
    except ValueError:
        pass
    else:
        short = number.compressed
        if "." in short:  # an IPv4 address inside one: TypeScript writes it in hexadecimal too
            high, low = divmod(int(number) & 0xFFFF_FFFF, 0x1_0000)
            short = f"::ffff:{high:x}:{low:x}"
        host = host.replace(f"[{literal}]", f"[{short}]")
    return address.replace(parts.netloc, host, 1)


def pin_path(home: str, address: str, tenant_id: str | None) -> str | None:
    """One file per API address and `tenant_id`. None: `home` is no home.

    A home that exists and is not a directory is no home either: the caller
    looks.

    Returns:
        The file's path, or ``None``.
    """
    directory = PurePath(home)
    if not directory.is_absolute():
        return None
    # The bytes of JavaScript's `JSON.stringify([address, tenantId ?? null])`.
    named = json.dumps([address, tenant_id], ensure_ascii=False, separators=(",", ":"))
    name = sha256(named.encode("utf-8", "backslashreplace")).hexdigest()
    return str(directory / ".beyond" / "node-keys" / name)


def untrusted_pin(path: str, why: str) -> BadInputError:
    """For a file that cannot be read or trusted: never treated as "nothing"."""
    return BadInputError(
        f"The remembered encryption key in {path} {why}. Fix or delete that file, or pass node_key."
    )


def check_pin_owner(path: str, mode: int, owner: int, user: int | None) -> None:
    """`mode` and `owner` from `stat`; `user` is None where there are no ids."""
    if user is not None and (owner != user or mode & (stat.S_IWGRP | stat.S_IWOTH)):
        raise untrusted_pin(path, "can be changed by another user")


def parse_pin(path: str, content: bytes) -> Pin:
    try:
        parsed: object = json.loads(content.decode("utf-8", "replace"))
    except (ValueError, RecursionError):
        parsed = None
    fields: Mapping[object, object] = parsed if is_mapping(parsed) else {}
    public_key = fields.get("publicKey")
    tenant_id = fields.get("tenantId")
    if (
        isinstance(public_key, str)
        and _public_key_bytes(public_key) is not None
        and isinstance(tenant_id, str)
        and tenant_id
    ):
        return Pin(public_key, tenant_id)
    raise untrusted_pin(path, "is damaged")


def pin_content(pin: Pin) -> bytes:
    text = json.dumps(
        {"publicKey": pin.public_key, "tenantId": pin.tenant_id},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return f"{text}\n".encode("utf-8", "backslashreplace")


def write_needed(
    known: Pin | None, seen: Pin | None, offered: Pin, *, accept: bool
) -> Write | None:
    """What to do to the file, given what it holds and what this client accepted before.

    ``known`` is what the file holds and ``seen`` what was accepted. "create" never replaces a file
    another process made first: its pin is then what is known.

    Returns:
        The write to make, or ``None`` when the file stays as it is.
    """
    if known == offered:
        return None
    if known is None and seen is None:
        return "create"
    return "replace" if accept else None


def check_pin(
    known: Pin | None,
    seen: Pin | None,
    offered: Pin,
    *,
    accept: bool,
    tenant_id: str | None,
) -> Pin:
    """Refuses a key or workspace other than the remembered one.

    Returns:
        What the client remembers from now on.
    """
    remembered = known if known is not None else seen
    if remembered is not None and remembered != offered and not accept:
        _changed(
            remembered.public_key,
            remembered.tenant_id,
            offered,
            named=tenant_id is not None,
        )
    return offered
