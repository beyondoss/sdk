"""The `env_vars` mapping: its checks, and what the API shows of stored variables.

The checks come before anything is sealed or sent.

No message here repeats a value, or anything that could be one by mistake.
"""

import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import (
    Final,
    Literal,
    Never,
    NotRequired,
    Required,
    TypeAlias,
    TypedDict,
    TypeVar,
)

from beyond_sdk._guards import Strings, bad, forget_frames, is_list, is_mapping
from beyond_sdk._secret import Secret
from beyond_sdk._words import EnvVarReason
from beyond_sdk.errors import (
    BeyondError,
    InvalidEnvVarError,
    ProtocolError,
    RefsInvalidError,
)

_T = TypeVar("_T")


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


@dataclass(frozen=True, slots=True)
class PlannedSecret:
    value: Secret
    allowed_hosts: tuple[str, ...]
    in_url: bool


@dataclass(frozen=True, slots=True)
class PlannedSetting:
    value: Secret
    refs: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class PlannedFrom:
    from_: str


PlannedVar: TypeAlias = PlannedSecret | PlannedSetting | PlannedFrom
Plan: TypeAlias = Mapping[str, PlannedVar]


def refuse(name: str, reason: EnvVarReason, why: str) -> Never:
    msg = f"{name}: {why}"
    raise InvalidEnvVarError(msg, key=name, reason=reason)


def _well_formed(text: str) -> bool:
    """A lone surrogate cannot be encoded, so the value could not be kept."""
    return not any("\ud800" <= c <= "\udfff" for c in text)


def _unusable_name(given: object) -> bool:
    return (
        not isinstance(given, str)
        or given in ("", ".", "..")
        or "=" in given
        # Exactly what nodes refuse in a name: a byte below 0x20, or 0x7f.
        or any(c < " " or c == "\x7f" for c in given)
        or not _well_formed(given)
    )


_BAD_NAME: Final = "A variable's name is empty or has characters a name cannot have."


def check_name(name: str) -> None:
    if _unusable_name(name):
        bad(_BAD_NAME)


# ---- allowed_hosts ----

# Public suffixes people mistake for their own domain. The API holds the full
# list and is the authority.
_PUBLIC_SUFFIXES: Final = frozenset(
    {
        "com",
        "net",
        "org",
        "io",
        "dev",
        "app",
        "co.uk",
        "github.io",
        "vercel.app",
        "netlify.app",
        "herokuapp.com",
        "s3.amazonaws.com",
        "cloudfront.net",
        "pages.dev",
        "workers.dev",
    }
)

_LABEL: Final = re.compile(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?")
_NOT_IN_HOST: Final = re.compile(r"[^!-~]|[@/\\?#\[\]]")
_PORT: Final = re.compile(r"[0-9]{1,5}")


def _canonical_name(host: str) -> bool:
    """Lower-case ASCII, IDNs as `xn--`, two labels or more, not an address."""
    if not 0 < len(host) <= 253:
        return False
    labels = host.split(".")
    if len(labels) < 2:
        return False
    if not all(len(part) <= 63 and _LABEL.fullmatch(part) for part in labels):
        return False
    last = labels[-1]
    # Whether an `xn--` label is a real one is left to the API, which refuses it
    # with the nodes' own tables before anything is stored.
    return not (last.isdigit() or last.startswith("0x"))


def _host_problem(entry: str) -> str | None:
    """`host`, `host:port`, `*.suffix` or `*.suffix:port`, in the one spelling nodes accept.

    Nothing is rewritten: another spelling would be sealed to something that does not open.

    Returns:
        What is wrong with the host, or ``None``.
    """
    wildcard = entry.startswith("*.")
    rest = entry[2:] if wildcard else entry
    if not rest or _NOT_IN_HOST.search(rest):
        return "must be host, host:port, *.suffix or *.suffix:port"
    host, colon, port = rest.rpartition(":")
    if not colon:
        host = rest
    else:
        if ":" in host:
            return "is an IP address: use a host name"
        if not _PORT.fullmatch(port) or not 1 <= int(port) <= 65535:
            return "has a port that is not a number from 1 to 65535"
    if not _canonical_name(host):
        return (
            "must be a full host name in lower case, an IDN in its xn-- form,"
            " no trailing dot, not an IP address (such as api.example.com)"
        )
    if wildcard and host in _PUBLIC_SUFFIXES:
        return "would cover every site under a public suffix: name the host you mean"
    return None


def _allowed_hosts(name: str, entry: Mapping[object, object]) -> tuple[str, ...]:
    """The list as sealed: each entry checked, none repeated, sorted."""
    given = entry.get("allowed_hosts")
    if "allowed_hosts" not in entry or (is_list(given) and len(given) == 0):
        refuse(
            name,
            "no_allowed_hosts",
            "a secret needs allowed_hosts, the hosts its value may be sent to."
            " If your program must read the value, pass secret: False.",
        )
    if not is_list(given):
        refuse(name, "invalid_host", "allowed_hosts must be a list of host names.")
    hosts: list[str] = []
    for index, host in enumerate(given):
        where = f"allowed_hosts entry {index + 1}"
        if not isinstance(host, str):
            refuse(name, "invalid_host", f"{where} is not a string.")
        problem = _host_problem(host)
        if problem is not None:
            refuse(name, "invalid_host", f"{where} {problem}.")
        hosts.append(host)
    hosts.sort()
    if len(set(hosts)) != len(hosts):
        refuse(name, "invalid_host", "allowed_hosts repeats an entry.")
    return tuple(hosts)


# ---- references of a setting ----

_KEY: Final = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_OWNER: Final = re.compile(r"[a-z][a-z0-9-]*")
# Unicode White_Space, which is what the server trims. `str.strip` takes more.
_WHITE_SPACE: Final = (
    "\t\n\v\f\r \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
    "\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
)


def _is_reference(inner: str) -> bool:
    match inner.split("."):
        case ["self", key]:
            return _KEY.fullmatch(key) is not None
        case ["services" | "groups", owner, key]:
            return bool(_OWNER.fullmatch(owner) and _KEY.fullmatch(key))
        case _:
            return False


def refs_of(name: str, value: str) -> tuple[str, ...]:
    """The references a setting names, sorted and without repeats."""
    refs: set[str] = set()
    # `$${{` is the text `${{` itself; any other `${{` opens a reference.
    i = 0
    while i < len(value):
        if value.startswith("$${{", i):
            i += 4
        elif value.startswith("${{", i):
            end = value.find("}}", i + 3)
            ref = value[i + 3 : end].strip(_WHITE_SPACE) if end >= 0 else ""
            if not _is_reference(ref):
                msg = (
                    f"{name}: the ${{{{ at character {i} is not a closed reference"
                    " to self.KEY, services.NAME.KEY or groups.NAME.KEY. Write"
                    " $${{ for the text itself."
                )
                raise RefsInvalidError(
                    msg,
                )
            refs.add(ref)
            i = end + 2
        else:
            i += 1
    return tuple(sorted(refs))


# ---- a setting must not be a key ----

_PREFIXES: Final = (
    ("sk_live_", "a Stripe secret key"),
    ("sk_test_", "a Stripe secret key"),
    ("rk_live_", "a Stripe restricted key"),
    ("rk_test_", "a Stripe restricted key"),
    ("whsec_", "a webhook signing secret"),
    ("ghp_", "a GitHub token"),
    ("gho_", "a GitHub token"),
    ("ghs_", "a GitHub token"),
    ("ghu_", "a GitHub token"),
    ("ghr_", "a GitHub token"),
    ("github_pat_", "a GitHub token"),
    ("glpat-", "a GitLab token"),
    ("xoxb-", "a Slack token"),
    ("xoxp-", "a Slack token"),
    ("xapp-", "a Slack token"),
    ("sk-ant-", "an Anthropic key"),
    ("sk-proj-", "an OpenAI key"),
    ("sk-svcacct-", "an OpenAI key"),
    ("AIza", "a Google API key"),
    ("npm_", "an npm token"),
    ("SG.", "a SendGrid key"),
)

# What JavaScript's `trim` removes, which is not what `str.strip` removes.
_TRIMMED: Final = _WHITE_SPACE.replace("\x85", "\ufeff")

_AWS_ID: Final = re.compile(r"(AKIA|ASIA)[A-Z0-9]{16}")
_PRIVATE_KEY: Final = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----")
_URL_PASSWORD: Final = re.compile(
    r"(postgres|postgresql|mysql|mongodb|mongodb\+srv|redis|rediss|amqp|amqps)"
    r"://[^/]*:[^/]+@"
)


def _utf16_length(text: str) -> int:
    """The length TypeScript sees: the lengths below are its."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def key_format(value: str) -> str | None:
    """Which known kind of key a value is, if any.

    Only recognised formats count: a long random string is as often a commit, a digest or an ID.

    Returns:
        The kind's name, or ``None``.
    """
    v = value.strip(_TRIMMED)
    for prefix, kind in _PREFIXES:
        if v.startswith(prefix) and _utf16_length(v) >= len(prefix) + 8:
            return kind
    if _AWS_ID.fullmatch(v):
        return "an AWS access key id"
    if _PRIVATE_KEY.search(v):
        return "a private key"
    if v.startswith("eyJ") and len(v.split(".")) == 3 and _utf16_length(v) > 40:
        return "a signed token (JWT)"
    if _URL_PASSWORD.match(v):
        return "a connection string with a password"
    return None


# ---- one entry ----

_FIELDS: Final = frozenset(
    {"value", "secret", "allowed_hosts", "in_url", "allow_key_shaped", "from"}
)


def _fields_of(name: str, given: object) -> Mapping[object, object]:
    """``given`` as a variable's dict, with no field that a variable does not have."""
    if isinstance(given, str):
        refuse(
            name,
            "bare_string",
            'write {"value": ..., "allowed_hosts": [...]} for a secret, or'
            ' {"value": ..., "secret": False} for a setting.',
        )
    if not is_mapping(given):
        bad(f"{name}: a variable is a dict.")
    # The field's name is not repeated: it could be a value written as a key.
    if not all(field in _FIELDS for field in given):
        bad(
            f"{name}: unknown field. A variable takes value, secret,"
            " allowed_hosts, in_url, allow_key_shaped or from.",
        )
    return given


def _plan_from(name: str, given: Mapping[object, object]) -> PlannedFrom:
    if len(given) > 1:
        refuse(
            name,
            "from_with_fields",
            "from takes a group's variable whole, with no other field.",
        )
    source = given["from"]
    if not (isinstance(source, str) and source.startswith("groups.") and _is_reference(source)):
        bad(f"{name}: from must be groups.NAME.KEY.")
    return PlannedFrom(source)


def _value_of(name: str, given: Mapping[object, object]) -> str:
    """The value of a secret or a setting, with its flags checked."""
    value = given.get("value")
    if not isinstance(value, str):
        bad(f"{name}: value must be a string.")
    if not _well_formed(value):
        bad(
            f"{name}: value has an unpaired surrogate, so it cannot be kept exact.",
        )
    for flag in ("secret", "in_url", "allow_key_shaped"):
        if flag in given and not isinstance(given[flag], bool):
            bad(
                f"{name}: secret, in_url and allow_key_shaped are True or False.",
            )
    return value


def _plan_setting(name: str, given: Mapping[object, object], value: str) -> PlannedSetting:
    if "allowed_hosts" in given:
        refuse(
            name,
            "hosts_on_setting",
            "the program holds a setting's value, so allowed_hosts has no"
            " meaning. Remove secret: False to keep it a secret.",
        )
    if "in_url" in given:
        refuse(name, "in_url_on_setting", "in_url is only for a secret.")
    kind = key_format(value)
    if kind is not None and given.get("allow_key_shaped") is not True:
        refuse(
            name,
            "key_shaped_setting",
            f"the value looks like {kind}, and a setting can be read by the"
            " program. Give it allowed_hosts to keep it a secret, or pass"
            " allow_key_shaped: True.",
        )
    return PlannedSetting(Secret(value), refs_of(name, value))


def _plan_var(name: str, given: object) -> PlannedVar:
    fields = _fields_of(name, given)
    if "from" in fields:
        return _plan_from(name, fields)
    value = _value_of(name, fields)
    if fields.get("secret") is False:
        return _plan_setting(name, fields, value)
    if "allow_key_shaped" in fields:
        bad(f"{name}: allow_key_shaped is only for a setting.")
    hosts = _allowed_hosts(name, fields)
    return PlannedSecret(Secret(value), hosts, fields.get("in_url") is True)


def _try_plan(env_vars: object) -> Plan | BeyondError:
    """The plan, or the refusal without the frames that saw the values."""
    try:
        if not is_mapping(env_vars):
            bad("env_vars is a dict of name to variable.")
        plan: dict[str, PlannedVar] = {}
        for name, given in env_vars.items():
            if not isinstance(name, str):
                bad(_BAD_NAME)
            check_name(name)
            plan[name] = _plan_var(name, given)
    except BeyondError as refusal:
        refusal.__context__ = None
        return refusal.with_traceback(None)
    return plan


def plan_vars(env_vars: object) -> Plan:
    """Every entry checked. Raises before anything is sealed or sent."""
    try:
        outcome = _try_plan(env_vars)
    except BaseException as error:
        forget_frames(error)  # an interrupt
        raise
    finally:
        # A traceback that shows locals must not show the values.
        del env_vars
    if isinstance(outcome, BeyondError):
        raise outcome
    return outcome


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
        applies_now: Secrets the programs already had: they use the new value within 10 seconds, or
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


def is_secret(stored: Mapping[str, EnvEntry], name: str) -> bool:
    entry = stored.get(name)
    return entry is not None and entry.secret
