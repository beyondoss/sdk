"""Encrypts values to the deployment's node key, so the API never sees them.

HPKE (RFC 9180) base mode: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256,
ChaCha20-Poly1305. The bytes must match what nodes open exactly: `info` is
`beyond/envvar/v2`, and `aad` is
len32(tenant) tenant len32(name) name u64be(generation) u32be(hosts)
(len32(host) host)* byte(secret) byte(in_url).
"""

import json
import struct
from base64 import b64encode
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from hashlib import sha256
from typing import Literal, TypeAlias, TypedDict

from pyhpke import AEADId, CipherSuite, KDFId, KEMId, PyHPKEError

from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._models.secret import Secret
from beyond_sdk._sealing.env_vars import (
    Plan,
    PlannedFrom,
    PlannedSecret,
    PlannedSetting,
    reject_variable,
)
from beyond_sdk.errors import BadInputError, ProtocolError

_SUITE = CipherSuite.new(
    KEMId.DHKEM_X25519_HKDF_SHA256,
    KDFId.HKDF_SHA256,
    AEADId.CHACHA20_POLY1305,
)
_INFO = b"beyond/envvar/v2"


@dataclass(frozen=True, slots=True)
class NodeKey:
    """A node key that passed its checks."""

    key_id: str
    public_key: bytes
    tenant_id: str


@dataclass(frozen=True, slots=True)
class Scope:
    """What a value is bound to: change any part and it does not open."""

    name: str
    generation: int
    # Checked, sorted and without repeats. Empty for a setting.
    allowed_hosts: tuple[str, ...]
    secret: bool
    in_url: bool


class Sealed(TypedDict):
    v: Literal[1]
    kid: str
    enc: str
    ct: str


# One entry of `env_vars` as the API takes it.
WireVar = TypedDict(
    "WireVar",
    {
        "from": str,
        "sealed": Sealed,
        "key_id": str,
        "generation": int,
        "allowed_hosts": list[str],
        "in_url": Literal[True],
        "secret": Literal[False],
        "refs": list[str],
    },
    total=False,
)

GenerationOf: TypeAlias = Callable[[str], int]


def first_generation(_: str) -> int:
    """For where nothing is stored yet."""
    return 1


def key_id_of(public_key: bytes) -> str:
    """hex(sha256(public_key)[..8]): the key's name in every envelope."""
    return sha256(public_key).digest()[:8].hex()


def _prefixed(text: str) -> bytes:
    encoded = text.encode()
    return struct.pack(">I", len(encoded)) + encoded


def aad(tenant_id: str, scope: Scope) -> bytes:
    return b"".join(
        (
            _prefixed(tenant_id),
            _prefixed(scope.name),
            struct.pack(">Q", scope.generation),
            struct.pack(">I", len(scope.allowed_hosts)),
            *map(_prefixed, scope.allowed_hosts),
            bytes((scope.secret, scope.in_url)),
        )
    )


def _envelope(key_id: str, enc: bytes, sealed: bytes) -> Sealed:
    return {
        "v": 1,
        "kid": key_id,
        "enc": b64encode(enc).decode("ascii"),
        "ct": b64encode(sealed).decode("ascii"),
    }


def seal(key: NodeKey, scope: Scope, value: Secret) -> Sealed:
    message = "Nothing could be encrypted to the key GET /v1/node-key answered with."
    cause: Exception | None = None
    try:
        recipient = _SUITE.kem.deserialize_public_key(key.public_key)
        enc, context = _SUITE.create_sender_context(recipient, info=_INFO)
        sealed = context.seal(value.reveal().encode(), aad=aad(key.tenant_id, scope))
    except UnicodeError:
        # Its text would repeat the value, so it is neither cause nor context:
        # the refusal is raised outside this block.
        pass
    except (PyHPKEError, ValueError) as error:
        drop_tracebacks(error)
        cause = error
    except BaseException as error:
        drop_tracebacks(error)  # an interrupt: the frames below hold the value
        raise
    else:
        return _envelope(key.key_id, enc, sealed)
    raise ProtocolError(message) from cause


def _seal_var(
    key: NodeKey,
    name: str,
    planned: PlannedSecret | PlannedSetting,
    generation: int,
) -> WireVar:
    match planned:
        case PlannedSecret(value, hosts, in_url):
            scope = Scope(name, generation, hosts, secret=True, in_url=in_url)
            entry: WireVar = {
                "sealed": seal(key, scope, value),
                "key_id": key.key_id,
                "allowed_hosts": list(hosts),
                "generation": generation,
            }
            if in_url:
                entry["in_url"] = True
            return entry
        case PlannedSetting(value, refs):
            scope = Scope(name, generation, (), secret=False, in_url=False)
            return {
                "sealed": seal(key, scope, value),
                "key_id": key.key_id,
                "secret": False,
                "refs": list(refs),
                "generation": generation,
            }


def seals_something(plan: Plan) -> bool:
    """Whether the node key is needed at all."""
    return any(not isinstance(planned, PlannedFrom) for planned in plan.values())


def seal_plan(
    plan: Plan,
    key: NodeKey | None,
    generation_of: GenerationOf,
    tenant_id: str | None = None,
) -> dict[str, WireVar]:
    """What the API takes. `key` may be None when nothing is sealed.

    `tenant_id` is the workspace the variables are going to, when known.

    Returns:
        Each variable by name, sealed where it is a secret.
    """
    entries: dict[str, WireVar] = {}
    for name, planned in plan.items():
        if isinstance(planned, PlannedFrom):
            entries[name] = {"from": planned.from_}
            continue
        if key is None:
            msg = "This plan seals something, so it needs the node key."
            raise ValueError(msg)
        # Sealed for another workspace, the value would be stored and never open.
        if tenant_id is not None and key.tenant_id != tenant_id:
            msg = (
                "That sandbox is in another workspace than the one your key seals"
                " for. Pass its workspace as tenant_id."
            )
            raise BadInputError(msg)
        entries[name] = _seal_var(key, name, planned, generation_of(name))
    return entries


def plan_digest(plan: Plan, key: NodeKey | None, generation_of: GenerationOf) -> str:
    """Equal for the same variables under the same key and generations.

    One idempotency key then repeats the bytes sealed before, instead of sealing
    again and conflicting with itself.

    Returns:
        The digest, in hexadecimal.
    """
    try:
        return _digest(plan, key, generation_of)
    except BaseException as error:
        drop_tracebacks(error)  # its locals hold every value
        raise


def _digest(plan: Plan, key: NodeKey | None, generation_of: GenerationOf) -> str:
    def part(name: str, planned: object) -> list[object]:
        match planned:
            case PlannedSecret(value, hosts, in_url):
                return [name, value.reveal(), hosts, in_url, generation_of(name)]
            case PlannedSetting(value, refs):
                return [name, value.reveal(), refs, generation_of(name)]
            case PlannedFrom(source):
                return [name, source]
            case _:
                msg = "Not a planned variable."
                raise TypeError(msg)

    whole = [
        None if key is None else [key.key_id, key.tenant_id],
        [part(name, planned) for name, planned in plan.items()],
    ]
    return sha256(json.dumps(whole).encode()).hexdigest()


def _setting_refs(plan: Plan) -> list[tuple[str, str]]:
    return [
        (name, ref)
        for name, planned in plan.items()
        if isinstance(planned, PlannedSetting)
        for ref in planned.refs
    ]


def _group_reference(plan: Plan, ref: str) -> str | None:
    """The `groups.NAME.KEY` a reference leads to, if it leads to one."""
    if ref.startswith("groups."):
        return ref
    planned = plan.get(ref.removeprefix("self.")) if ref.startswith("self.") else None
    return planned.from_ if isinstance(planned, PlannedFrom) else None


def groups_referenced(plan: Plan) -> frozenset[str]:
    """The groups whose secret names `refuse_secret_refs` needs, when their project is known."""
    references = (_group_reference(plan, ref) for _, ref in _setting_refs(plan))
    return frozenset(ref.split(".")[1] for ref in references if ref is not None)


def refuse_secret_refs(
    plan: Plan,
    secret_named: Callable[[str], bool],
    group_secrets: Mapping[str, Collection[str]] | None,
) -> None:
    """A setting cannot be built from a secret: the program would hold its value.

    Refused for what can be seen: this write, what is stored (`secret_named`)
    and groups. `group_secrets` is None when the project is not known; else it
    has every group of `groups_referenced`, empty for one that is not there.
    """
    for name, ref in _setting_refs(plan):
        source = _group_reference(plan, ref)
        if source is not None:
            _, group, key = source.split(".")
            is_secret = group_secrets is not None and key in group_secrets[group]
        elif ref.startswith("self."):
            other = ref.removeprefix("self.")
            planned = plan.get(other)
            is_secret = (
                secret_named(other) if planned is None else isinstance(planned, PlannedSecret)
            )
        else:
            is_secret = False
        if is_secret:
            reject_variable(
                name,
                "secret_in_setting",
                f"a setting cannot reference the secret {ref}: the program would"
                " hold its value. Use from, or make this a secret.",
            )
