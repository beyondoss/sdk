"""Where a call or a result is spelled differently in Python. The one table of the adapter.

The rules of ``py/DESIGN.md`` need no entry per method: ``camelCase`` is ``snake_case``, an options
object is keyword arguments, and positional parameters are read off the Python signature.
"""

import inspect
import re
import signal
from collections.abc import Callable
from typing import Final, TypeAlias

from beyond_sdk._async import api
from beyond_sdk._generated import platform

#: A method of the SDK, found by name: its parameters are read from its signature.
Method: TypeAlias = Callable[..., object]

#: ``fooMs`` and ``fooSeconds`` are ``foo``, in seconds. This is ``fooMs``'s divisor.
UNITS: Final = {"Ms": 1000, "Seconds": 1}

#: Durations, which TypeScript always writes with their unit.
SUFFIXED: Final = frozenset({"ttl", "idle_ttl", "wait_timeout", "request_timeout"})

#: ``null`` for "no limit" is ``math.inf``: ``None`` means left out in Python.
NO_LIMIT: Final = frozenset({"ttl", "idle_ttl"})

#: Arguments whose keys are the caller's own names, so they are not respelled.
USER_KEYED: Final = frozenset({"labels", "env_vars", "variables", "env"})

#: A duration in a result, and what TypeScript calls it: the unit is in its name there.
DURATIONS: Final = {
    "idle_ttl": ("idleTtlSeconds", 1),
    "freshness": ("freshnessSeconds", 1),
    "stale_after": ("staleAfterSeconds", 1),
    "waited": ("waitedMs", 1000),
    "elapsed": ("elapsedMs", 1000),
    "timeout": ("timeoutMs", 1000),
}

#: ``None`` is ``null`` in TypeScript for these, and ``undefined`` (left out) for every other.
NULLABLE: Final = frozenset(
    {
        "expires_at",
        "idle_ttl",
        "last_active_at",
        "eligible_at",
        "observed_at",
        "freshness",
        "checked_at",
        "traffic_access_token",
        "name",
        "exit_code",
        "signal",
        "source_volume_id",
    }
)

#: ``None``, but TypeScript has the key, holding ``undefined``.
PRESENT: Final = frozenset({"next"})

#: A field whose values name fields, so they are respelled too.
NAMING: Final = frozenset({"saved"})

#: And these, only on the class named.
CLASS_NULLABLE: Final = {
    "JobInfo": frozenset({"run", "pty", "end", "ended_at", "num", "kind"}),
}

#: What TypeScript has on an entry of a union, where Python has a class per entry.
TAGS: Final[dict[str, dict[str, str | None]]] = {
    "Stdout": {"type": "stdout"},
    "Stderr": {"type": "stderr"},
    "ShellExit": {"type": "shell_exit"},
    "Exit": {"type": "exit"},
    "Killed": {"type": "signal"},
    "TimedOut": {"type": "timed_out"},
    "JobExited": {"type": "exited", "signal": None},
    "JobKilled": {"type": "killed", "exitCode": None},
    "JobLost": {"type": "lost", "exitCode": None, "signal": None},
}

#: A field of one class that TypeScript calls something else.
CLASS_FIELDS: Final = {("LogUnknown", "api_type"): "kind", ("JobInfo", "api_state"): "rawState"}

#: A field of one class that TypeScript does not have.
LEFT_OUT: Final = frozenset({("Collected", "stderr_ranges")})

#: Properties that are fields in TypeScript.
DERIVED: Final = {
    "Collected": ("stdout", "stderr"),
    "FileListing": ("truncated",),
    "SearchFilesResult": ("truncated",),
}


def _signal_name(number: object) -> object:
    return signal.Signals(number).name if isinstance(number, int) else number


def _octal(mode: object) -> object:
    return format(mode, "04o") if isinstance(mode, int) else mode


#: A value TypeScript writes another way: a signal's name, a mode in octal.
CONVERTED: Final[dict[tuple[str, str], Callable[[object], object]]] = {
    ("JobKilled", "signal"): _signal_name,
    ("FileStat", "mode"): _octal,
    ("TaggedFileStat", "mode"): _octal,
}

#: A list with a count beside it, which TypeScript gives as the list.
AS_LIST: Final = {"JobList": "jobs"}

#: A method here, under the names on the left (an owner and the name TypeScript calls).
METHODS: Final = {
    ("JobStdin", "end"): "close",
    ("Job", "signal"): "send_signal",
    ("Files", "read_stream"): "open",
}

#: These take the program and its arguments as one list, not two.
ONE_COMMAND: Final = frozenset({("Sandbox", "exec"), ("Sandbox", "stream"), ("Jobs", "start")})

#: What these give is entered during the call, and read as a stream of bytes.
BYTE_STREAMS: Final = frozenset({("Files", "open")})

#: An option of one call under another name, or another value.
OPTIONS: Final = {("Job", "output"): {"from": "offset"}, ("Job", "collect"): {"from": "offset"}}

#: ``encoding: "utf8"`` is ``text=True``.
TEXT: Final = frozenset({("Job", "output"), ("Job", "collect")})

#: A read property that is a method here: it is called for the answer.
READ_BY_CALL: Final = frozenset({("Sandbox", "traffic_access_token")})

#: ``number`` in Python, ``bigint`` in TypeScript.
BIG: Final = frozenset({"generation", "next_generation"})

#: A field TypeScript spells another way than the rule says.
FIELDS: Final = {"lost_bytes": "bytes"}

#: ``None`` in Python is ``{ visible: false }`` in TypeScript, and a value is ``visible: true``.
HIDEABLE: Final = frozenset({("Build", "output")})

#: What TypeScript's printed JSON leaves out of an object. Python has no JSON form, so the
#: stand-in's is what the object holds, less these.
UNPRINTED: Final = frozenset({("Build", "output")})

#: The only fields in the printed JSON of an object that TypeScript prints so.
PRINTED: Final = {"Job": ("id", "scope")}

#: What TypeScript passes by place and Python takes by name only.
BY_PLACE: Final = {("EnvGroups", "set"): ("key", "variable"), ("EnvGroups", "unset"): ("key",)}

#: A class's ``delete(id)`` is ``delete_by_id(id)``: the instance already has ``delete()``.
ON_CLASS: Final = {"delete": "delete_by_id"}


def _operations() -> dict[tuple[str, str], tuple[str, str]]:
    """The group and method of each operation, read from the generated code."""
    requests = {
        name: (verb, re.sub(r"\{_segment\('(\w+?)_?', \w+\)\}", r"{\1}", path))
        for name, verb, path in re.findall(
            r'^def (\w+)\((?:(?!^def ).)*?method="(\w+)",\s+path=f?"([^\n]+)",$',
            inspect.getsource(platform),
            re.MULTILINE | re.DOTALL,
        )
    }
    client = inspect.getsource(api)
    groups = {
        cls: group for group, cls in re.findall(r"^    (\w+): (Async\w+Api)$", client, re.MULTILINE)
    }
    found: dict[tuple[str, str], tuple[str, str]] = {}
    for cls, body in re.findall(
        r"^class (\w+Api)\b(.*?)(?=^class |\Z)", client, re.MULTILINE | re.DOTALL
    ):
        for name, operation in re.findall(
            r"async def (\w+)\((?:(?!async def ).)*?operations\.(\w+)\(", body, re.DOTALL
        ):
            found[requests[operation]] = (groups[cls], name)
    return found


#: ``beyond.api.GET(path)`` is a method per operation on ``beyond.api``.
OPERATIONS: Final = _operations()


def owner(value: object) -> str:
    """The name a table knows an object's class by."""
    name = type(value).__name__.removeprefix("Async")
    return {"OwnedSandbox": "Sandbox", "PipedJob": "Job", "PtyJob": "Job"}.get(name, name)


def snake(name: str) -> str:
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name).lower()


def camel(name: str) -> str:
    first, *rest = name.split("_")
    return first + "".join(word[:1].upper() + word[1:] for word in rest)
