"""The checks of ``env_vars``, made before anything is sealed or sent. No I/O.

No message here repeats a value, or anything that could be one by mistake.
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final, Never, TypeAlias

from beyond_sdk._base_error import BeyondError
from beyond_sdk._checks import drop_tracebacks, is_list, is_mapping, reject
from beyond_sdk._literals import EnvVarReason
from beyond_sdk._models.secret import Secret
from beyond_sdk.errors import InvalidEnvVarError, RefsInvalidError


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


def reject_variable(name: str, reason: EnvVarReason, why: str) -> Never:
    msg = f"{name}: {why}"
    raise InvalidEnvVarError(msg, key=name, reason=reason)


def _well_formed(text: str) -> bool:
    """A lone surrogate cannot be encoded, so the value could not be kept."""
    return not any("\ud800" <= c <= "\udfff" for c in text)


def _invalid_name(name: object) -> bool:
    return (
        not isinstance(name, str)
        or name in ("", ".", "..")
        or "=" in name
        # Exactly what nodes refuse in a name: a byte below 0x20, or 0x7f.
        or any(c < " " or c == "\x7f" for c in name)
        or not _well_formed(name)
    )


_BAD_NAME: Final = "A variable's name is empty or has characters a name cannot have."


def check_name(name: str) -> None:
    if _invalid_name(name):
        reject(_BAD_NAME)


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
    listed = entry.get("allowed_hosts")
    if "allowed_hosts" not in entry or (is_list(listed) and len(listed) == 0):
        reject_variable(
            name,
            "no_allowed_hosts",
            "a secret needs allowed_hosts, the hosts its value may be sent to."
            " If your program must read the value, pass secret: False.",
        )
    if not is_list(listed):
        reject_variable(name, "invalid_host", "allowed_hosts must be a list of host names.")
    hosts: list[str] = []
    for index, host in enumerate(listed):
        where = f"allowed_hosts entry {index + 1}"
        if not isinstance(host, str):
            reject_variable(name, "invalid_host", f"{where} is not a string.")
        problem = _host_problem(host)
        if problem is not None:
            reject_variable(name, "invalid_host", f"{where} {problem}.")
        hosts.append(host)
    hosts.sort()
    if len(set(hosts)) != len(hosts):
        reject_variable(name, "invalid_host", "allowed_hosts repeats an entry.")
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


def _fields_of(name: str, entry: object) -> Mapping[object, object]:
    """``given`` as a variable's dict, with no field that a variable does not have."""
    if isinstance(entry, str):
        reject_variable(
            name,
            "bare_string",
            'write {"value": ..., "allowed_hosts": [...]} for a secret, or'
            ' {"value": ..., "secret": False} for a setting.',
        )
    if not is_mapping(entry):
        reject(f"{name}: a variable is a dict.")
    # The field's name is not repeated: it could be a value written as a key.
    if not all(field in _FIELDS for field in entry):
        reject(
            f"{name}: unknown field. A variable takes value, secret,"
            " allowed_hosts, in_url, allow_key_shaped or from.",
        )
    return entry


def _plan_from(name: str, fields: Mapping[object, object]) -> PlannedFrom:
    if len(fields) > 1:
        reject_variable(
            name,
            "from_with_fields",
            "from takes a group's variable whole, with no other field.",
        )
    source = fields["from"]
    if not (isinstance(source, str) and source.startswith("groups.") and _is_reference(source)):
        reject(f"{name}: from must be groups.NAME.KEY.")
    return PlannedFrom(source)


def _value_of(name: str, fields: Mapping[object, object]) -> str:
    """The value of a secret or a setting, with its flags checked."""
    value = fields.get("value")
    if not isinstance(value, str):
        reject(f"{name}: value must be a string.")
    if not _well_formed(value):
        reject(
            f"{name}: value has an unpaired surrogate, so it cannot be kept exact.",
        )
    for flag in ("secret", "in_url", "allow_key_shaped"):
        if flag in fields and not isinstance(fields[flag], bool):
            reject(
                f"{name}: secret, in_url and allow_key_shaped are True or False.",
            )
    return value


def _plan_setting(name: str, fields: Mapping[object, object], value: str) -> PlannedSetting:
    if "allowed_hosts" in fields:
        reject_variable(
            name,
            "hosts_on_setting",
            "the program holds a setting's value, so allowed_hosts has no"
            " meaning. Remove secret: False to keep it a secret.",
        )
    if "in_url" in fields:
        reject_variable(name, "in_url_on_setting", "in_url is only for a secret.")
    kind = key_format(value)
    if kind is not None and fields.get("allow_key_shaped") is not True:
        reject_variable(
            name,
            "key_shaped_setting",
            f"the value looks like {kind}, and a setting can be read by the"
            " program. Give it allowed_hosts to keep it a secret, or pass"
            " allow_key_shaped: True.",
        )
    return PlannedSetting(Secret(value), refs_of(name, value))


def _plan_var(name: str, variable: object) -> PlannedVar:
    fields = _fields_of(name, variable)
    if "from" in fields:
        return _plan_from(name, fields)
    value = _value_of(name, fields)
    if fields.get("secret") is False:
        return _plan_setting(name, fields, value)
    if "allow_key_shaped" in fields:
        reject(f"{name}: allow_key_shaped is only for a setting.")
    hosts = _allowed_hosts(name, fields)
    return PlannedSecret(Secret(value), hosts, fields.get("in_url") is True)


def _try_plan(env_vars: object) -> Plan | BeyondError:
    """The plan, or the refusal without the frames that saw the values."""
    try:
        if not is_mapping(env_vars):
            reject("env_vars is a dict of name to variable.")
        plan: dict[str, PlannedVar] = {}
        for name, variable in env_vars.items():
            if not isinstance(name, str):
                reject(_BAD_NAME)
            check_name(name)
            plan[name] = _plan_var(name, variable)
    except BeyondError as refusal:
        refusal.__context__ = None
        return refusal.with_traceback(None)
    return plan


def plan_vars(env_vars: object) -> Plan:
    """Every entry checked. Raises before anything is sealed or sent."""
    try:
        outcome = _try_plan(env_vars)
    except BaseException as error:
        drop_tracebacks(error)  # an interrupt
        raise
    finally:
        # A traceback that shows locals must not show the values.
        del env_vars
    if isinstance(outcome, BeyondError):
        raise outcome
    return outcome
