"""Variables: what you write, and what the API shows of the stored ones, never a value. No I/O."""

import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Never, NotRequired, Required, TypeAlias, TypedDict, TypeVar, final

from beyond_sdk._checks import Strings, is_list, is_mapping
from beyond_sdk.errors import ProtocolError

_T = TypeVar("_T")


@final
class SecretVar(TypedDict):
    """A secret, the default kind of variable. The sandbox sees only a placeholder.

    The real value is put into the headers of HTTPS requests to ``allowed_hosts``, and nowhere else.

    Attributes:
        value: The secret.
        allowed_hosts: One or more of ``host``, ``host:port``, ``*.suffix`` or ``*.suffix:port``.
        secret: ``True``, or left out.
        in_url: Also replace the placeholder in the URL's path and query, never the body. The
            receiving host may log it. Left out, off.
    """

    value: str
    allowed_hosts: Strings
    secret: NotRequired[Literal[True]]
    in_url: NotRequired[bool]


@final
class SettingVar(TypedDict):
    """A plain setting: programs in the sandbox read the value.

    It may reference ``${{ self.KEY }}``, ``${{ services.NAME.KEY }}`` or ``${{ groups.NAME.KEY
    }}``; write ``$${{`` for that text itself.

    Attributes:
        value: The setting.
        secret: ``False``, which is what makes it a setting.
        allow_key_shaped: Send a value that looks like a key as a setting anyway. Left out, such a
            value is refused.
    """

    value: str
    secret: Literal[False]
    allow_key_shaped: NotRequired[bool]


SharedVar = TypedDict("SharedVar", {"from": Required[str]})
"""A shared group's variable, taken whole: ``{"from": "groups.NAME.KEY"}``."""


EnvVar: TypeAlias = SecretVar | SettingVar | SharedVar
"""One variable: a secret, a setting or a shared one. A bare string is not one."""


EnvVars: TypeAlias = Mapping[str, EnvVar]
"""Variables by name."""


GroupVar: TypeAlias = SecretVar | SettingVar
"""One variable of a shared group. A group takes none from another group."""


# ---- what the API shows of stored variables: never a value ----


@dataclass(frozen=True, slots=True, kw_only=True)
class SecretEntry:
    """What is stored for a secret. Never its value.

    Attributes:
        generation: Its version, which rises with each change.
        updated_at: When it was last set.
        revoked: It was deleted and has no value.
        from_: ``groups.NAME.KEY`` when it is a shared variable taken whole, else ``None``.
        refs: Empty for a secret.
        allowed_hosts: The hosts it may be sent to.
        in_url: Whether it is also replaced in URLs.
        secret: ``True``.
    """

    generation: int
    updated_at: datetime | None
    revoked: bool
    from_: str | None
    refs: tuple[str, ...]
    allowed_hosts: tuple[str, ...]
    in_url: bool
    secret: Literal[True] = True


@dataclass(frozen=True, slots=True, kw_only=True)
class SettingEntry:
    """What is stored for a setting. Never its value.

    Attributes:
        generation: Its version, which rises with each change.
        updated_at: When it was last set.
        revoked: It was deleted and has no value.
        from_: ``groups.NAME.KEY`` when it is a shared variable taken whole, else ``None``.
        refs: The variables its value references.
        secret: ``False``.
    """

    generation: int
    updated_at: datetime | None
    revoked: bool
    from_: str | None
    refs: tuple[str, ...]
    secret: Literal[False] = False


EnvEntry: TypeAlias = SecretEntry | SettingEntry
"""What is stored for a name. ``secret`` tells the two apart."""


WarningCode: TypeAlias = Literal["in_url_enabled", "allowed_hosts_widened", "unknown"]
"""What an ``EnvWarning`` is about. ``"unknown"`` is one this version has no name for."""


@dataclass(frozen=True, slots=True)
class EnvWarning:
    """Something a change did that you should know about, though it succeeded.

    Attributes:
        code: What happened. ``"unknown"`` is a warning newer than this SDK.
        key: The variable.
        message: What happened, in words.
        api_code: The API's own word when ``code`` is ``"unknown"``.
    """

    code: WarningCode
    key: str
    message: str
    api_code: str | None = None


@dataclass(frozen=True, slots=True)
class EnvList:
    """What is stored for a sandbox, without values.

    Attributes:
        vars: The entries by name.
        warnings: What you should know about them.
    """

    vars: Mapping[str, EnvEntry]
    warnings: tuple[EnvWarning, ...]


@dataclass(frozen=True, slots=True)
class EnvChange:
    """When a change of variables reaches the programs in a sandbox.

    Attributes:
        applies_now: Secrets the programs already had: they use the new value within seconds, or
            after an idle or paused sandbox wakes.
        applies_at_restart: Names that wait for ``restart()``: settings, and names that are new.
        warnings: What you should know about the change.
    """

    applies_now: tuple[str, ...]
    applies_at_restart: tuple[str, ...]
    warnings: tuple[EnvWarning, ...]


@dataclass(frozen=True, slots=True)
class EnvGroupSummary:
    """A shared group, without what it holds.

    Attributes:
        id: The group's ID.
        app_id: Its project.
        name: Its name.
    """

    id: str
    app_id: str
    name: str


@dataclass(frozen=True, slots=True)
class EnvGroup:
    """A shared group and what it holds, without values.

    Attributes:
        id: The group's ID.
        app_id: Its project.
        name: Its name.
        vars: The entries by name.
    """

    id: str
    app_id: str
    name: str
    vars: Mapping[str, EnvEntry]


def _wrong(at: str | None, expected: str) -> Never:
    msg = f"The API's answer is not as expected: {at or 'the body'} should be {expected}."
    raise ProtocolError(
        msg,
    )


def _within(at: str | None, name: str) -> str:
    return name if at is None else f"{at}.{name}"


def _fields(value: object, at: str | None) -> Mapping[object, object]:
    if not is_mapping(value):
        _wrong(at, "an object")
    return value


def _str(value: object, at: str) -> str:
    if not isinstance(value, str):
        _wrong(at, "a string")
    return value


def _bool(value: object, at: str) -> bool:
    if not isinstance(value, bool):
        _wrong(at, "true or false")
    return value


def _time(value: object, at: str) -> datetime:
    if isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            _wrong(at, "a time")
        if moment.utcoffset() is not None:
            return moment
    _wrong(at, "a time")


def _strings(value: object, at: str) -> tuple[str, ...]:
    if not is_list(value):
        _wrong(at, "a list")
    return tuple(_str(item, f"{at}[{i}]") for i, item in enumerate(value))


def _optional(
    fields: Mapping[object, object],
    name: str,
    at: str | None,
    check: Callable[[object, str], _T],
) -> _T | None:
    value = fields.get(name)
    return None if value is None else check(value, _within(at, name))


def generation(value: object, at: str | None = None) -> int:
    """A whole number, or the digits of a long one."""
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,20}", value):
        return int(value)
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    if isinstance(value, float) and value.is_integer() and abs(value) < 2**53:
        return int(value)
    msg = f"The API's answer is not as expected: {at or 'a generation'} should be a whole number."
    raise ProtocolError(
        msg,
    )


def _entry(value: object, at: str) -> EnvEntry:
    wire = _fields(value, at)
    allowed_hosts = _optional(wire, "allowed_hosts", at, _strings)
    source = _optional(wire, "from", at, _str)
    stored = generation(wire.get("generation"), _within(at, "generation"))
    in_url = _optional(wire, "in_url", at, _bool)
    refs = _optional(wire, "refs", at, _strings) or ()
    revoked = _optional(wire, "revoked", at, _bool) or False
    secret = _bool(wire.get("secret"), _within(at, "secret"))
    updated_at = _optional(wire, "updated_at", at, _time)
    if secret:
        return SecretEntry(
            generation=stored,
            updated_at=updated_at,
            revoked=revoked,
            from_=source,
            refs=refs,
            allowed_hosts=allowed_hosts or (),
            in_url=in_url or False,
        )
    return SettingEntry(
        generation=stored,
        updated_at=updated_at,
        revoked=revoked,
        from_=source,
        refs=refs,
    )


def _entries(value: object, at: str) -> Mapping[str, EnvEntry]:
    return {str(name): _entry(item, f"{at}.{name}") for name, item in _fields(value, at).items()}


def _warning(value: object, at: str) -> EnvWarning:
    wire = _fields(value, at)
    api_code = _str(wire.get("code"), f"{at}.code")
    key = _str(wire.get("key"), f"{at}.key")
    message = _str(wire.get("message"), f"{at}.message")
    match api_code:
        case "in_url_enabled" | "allowed_hosts_widened":
            return EnvWarning(api_code, key, message)
        case _:
            return EnvWarning("unknown", key, message, api_code)


def env_list(value: object) -> EnvList:
    """A sandbox's variables, or the answer to a change of them."""
    wire = _fields(value, None)
    stored = _entries(wire.get("vars"), "vars")
    warnings = wire.get("warnings")
    if warnings is None:
        return EnvList(stored, ())
    if not is_list(warnings):
        _wrong("warnings", "a list")
    return EnvList(
        stored,
        tuple(_warning(item, f"warnings[{i}]") for i, item in enumerate(warnings)),
    )


def env_group_summary(value: object, at: str | None = None) -> EnvGroupSummary:
    wire = _fields(value, at)
    return EnvGroupSummary(
        _str(wire.get("id"), _within(at, "id")),
        _str(wire.get("app_id"), _within(at, "app_id")),
        _str(wire.get("name"), _within(at, "name")),
    )


def env_group(value: object, at: str | None = None) -> EnvGroup:
    summary = env_group_summary(value, at)
    stored = _entries(_fields(value, at).get("vars"), _within(at, "vars"))
    return EnvGroup(summary.id, summary.app_id, summary.name, stored)


def next_generation(stored: Mapping[str, EnvEntry], name: str) -> int:
    """Where a write to ``name`` goes: one past what is stored."""
    entry = stored.get(name)
    return 1 if entry is None else entry.generation + 1


def has_value(stored: Mapping[str, EnvEntry], name: str) -> bool:
    """Whether ``name`` is stored and was not deleted."""
    entry = stored.get(name)
    return entry is not None and not entry.revoked


def is_secret(stored: Mapping[str, EnvEntry], name: str) -> bool:
    entry = stored.get(name)
    return entry is not None and entry.secret
