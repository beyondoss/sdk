"""Values over the pipe: JSON from TypeScript into Python's arguments, and results back."""

import base64
import dataclasses
import inspect
import math
import re
from collections.abc import Callable, Mapping, Sequence
from contextvars import ContextVar
from datetime import datetime, timedelta
from typing import Protocol, TypeGuard

import msgspec
import spelling

from beyond_sdk import BeyondError, LogCalculation, Notify, PtySize, Secret

#: The client whose call is running: a request to a sandbox is its ``fetch``'s to see.
ORIGIN: ContextVar[str | None] = ContextVar("origin", default=None)


def is_map(value: object) -> TypeGuard[Mapping[str, object]]:
    return isinstance(value, Mapping)


def is_list(value: object) -> TypeGuard[list[object] | tuple[object, ...]]:
    return isinstance(value, list | tuple)


def _is_sequence(value: object) -> TypeGuard[Sequence[object]]:
    return isinstance(value, Sequence)


# In: what TypeScript passed.


class Marks(Protocol):
    """Makes what a mark in a message stands for."""

    def callback(self, ref: str) -> object: ...

    def source(self, ref: str) -> object: ...


_FLAGS = {"i": re.IGNORECASE, "m": re.MULTILINE, "s": re.DOTALL}


def plain(value: object, marks: Marks) -> object:
    """A value as it stands: the marks become Python values, and no key is respelled."""
    if is_list(value):
        return [plain(item, marks) for item in value]
    if not is_map(value):
        return value
    if "$date" in value:
        return datetime.fromisoformat(str(value["$date"]))
    if "$number" in value:
        return float(str(value["$number"]))
    if "$big" in value:
        return int(str(value["$big"]))
    if "$callback" in value:
        return marks.callback(str(value["$callback"]))
    if "$bytes" in value:
        return base64.b64decode(str(value["$bytes"]))
    if "$unreadable" in value:
        return object()  # a stream someone else reads: nothing can be taken from it
    if "$source" in value:
        return marks.source(str(value["$source"]))
    if "$regex" in value:
        flags = sum(flag for letter, flag in _FLAGS.items() if letter in str(value["flags"]))
        return re.compile(str(value["$regex"]), flags)
    return {key: plain(item, marks) for key, item in value.items()}


def options(value: object, marks: Marks) -> object:
    """An options object, or anything inside one: keys and units as Python has them."""
    if is_list(value):
        return [options(item, marks) for item in value]
    if not is_map(value) or any(key.startswith("$") for key in value):
        return plain(value, marks)
    return dict(option(key, item, marks) for key, item in value.items())


def option(key: str, value: object, marks: Marks) -> tuple[str, object]:
    for suffix, divisor in spelling.UNITS.items():
        if key.endswith(suffix):
            name = spelling.snake(key.removesuffix(suffix))
            if value is None and name in spelling.NO_LIMIT:
                return name, math.inf
            given = plain(value, marks)
            if isinstance(given, int | float):
                return name, given / divisor
            return name, given
    name = spelling.snake(key)
    if spelling.camel(name) != key or name in spelling.SUFFIXED:
        # Not how TypeScript spells it (``sandbox_id``, ``baseURL``, ``ttl``), so it stays a name
        # Python does not have. The ending keeps it apart, and the refusal still names it.
        return f"{key}_", argument(name, value, marks)
    return name, argument(name, value, marks)


def _built(name: str, value: object) -> object:
    """An argument that is a class of the SDK where TypeScript takes a plain object."""
    match name, value:
        case "pty", {"cols": int(cols), "rows": int(rows)}:
            return PtySize(cols, rows)
        case "notify", {"url": str(url), "token": str(token)}:
            return Notify(url, token=token)
        case "calculations", _ if is_list(value):
            return [msgspec.convert(item, LogCalculation) for item in value]
        case _:
            return value


def argument(name: str, value: object, marks: Marks) -> object:
    """The argument of the parameter ``name``."""
    if name in ("pty", "notify", "calculations"):
        return _built(name, options(value, marks))
    if name not in spelling.USER_KEYED:
        return options(value, marks)
    if not is_map(value):
        return plain(value, marks)
    return {key: options(item, marks) for key, item in value.items()}


# Out: what Python answered.


def _is_data(value: object) -> bool:
    plain_kinds = (str, int, float, bytes, datetime, timedelta, Secret, msgspec.Struct)
    if value is None or isinstance(value, plain_kinds) or is_map(value) or is_list(value):
        return True
    return dataclasses.is_dataclass(value)


def _unprinted(owner: str, data: dict[str, object]) -> list[str]:
    printed = spelling.PRINTED.get(owner)
    if printed is not None:
        return [name for name in data if name not in printed]
    return [spelling.camel(name) for of, name in spelling.UNPRINTED if of == owner]


class Refs:
    """What stays here and travels as a reference."""

    def __init__(self) -> None:
        self._held: dict[str, object] = {}
        #: The client each reference came through.
        self._origins: dict[str, str | None] = {}
        #: The ports a sandbox has ever said it publishes, so that a stale URL shows.
        self._ports: dict[str, set[int]] = {}
        self._count = 0

    def get(self, ref: str) -> object:
        return self._held[ref]

    def origin(self, ref: str) -> str | None:
        return self._origins.get(ref)

    def keep(self, value: object) -> str:
        for ref, held in self._held.items():
            if held is value:
                return ref
        self._count += 1
        ref = f"o{self._count}"
        self._held[ref] = value
        self._origins[ref] = ORIGIN.get()
        return ref

    def encode(self, value: object) -> object:
        if value is None or isinstance(value, bool | str | int):
            return value
        if isinstance(value, float):
            return value if math.isfinite(value) else {"$inf": True}
        if isinstance(value, bytes):
            return {"$bytes": base64.b64encode(value).decode()}
        if isinstance(value, re.Match):
            return None  # TypeScript's ``waitForOutput`` gives nothing
        if isinstance(value, datetime):
            return {"$date": value.isoformat()}
        if isinstance(value, Secret):
            return {"$secret": value.reveal()}
        if isinstance(value, msgspec.Struct):
            return msgspec.to_builtins(value)  # the API's own shape, spelled as it spells it
        if dataclasses.is_dataclass(value) and not isinstance(value, type):
            return self.record(value, type(value).__name__)
        if is_map(value):
            return {key: self.encode(item) for key, item in value.items()}
        # Forks are a tuple with methods: only a bare list or tuple is just its items.
        if is_list(value) and type(value) in (list, tuple):
            return [self.encode(item) for item in value]
        return self.handle(value)

    def record(self, value: object, kind: str) -> object:
        """A result as TypeScript has it: its fields, and what tells a union's entries apart."""
        items = spelling.AS_LIST.get(kind)
        if items is not None:
            listed: object = getattr(value, items)
            return self.encode(listed)
        assert dataclasses.is_dataclass(value)
        found: dict[str, object] = dict(spelling.TAGS.get(kind, {}))
        names = [field.name for field in dataclasses.fields(value)]
        for name in [*names, *spelling.DERIVED.get(kind, ())]:
            if (kind, name) in spelling.LEFT_OUT:
                continue
            if (kind, name) == ("JobInfo", "api_state") and getattr(value, "state") != "unknown":  # noqa: B009
                continue
            held: object = getattr(value, name)
            found.update(self.member(name, held, kind))
        return found

    def member(self, name: str, value: object, kind: str = "") -> dict[str, object]:
        """One field of a result under TypeScript's name; none where TypeScript has none."""
        key = spelling.CLASS_FIELDS.get((kind, name)) or spelling.FIELDS.get(name)
        key = key or spelling.camel(name)
        converted = spelling.CONVERTED.get((kind, name))
        if converted is not None:
            return {key: converted(value)}
        if isinstance(value, timedelta):
            value = value.total_seconds()
        if name in spelling.DURATIONS and isinstance(value, int | float):
            key, unit = spelling.DURATIONS[name]
            return {key: value * unit}
        if name in spelling.NAMING and is_list(value):
            return {key: [spelling.camel(str(item)) for item in value]}
        if value is None:
            key = spelling.DURATIONS[name][0] if name in spelling.DURATIONS else key
            if name in spelling.PRESENT:
                return {key: {"$undefined": True}}
            nullable = name in spelling.NULLABLE or name in spelling.CLASS_NULLABLE.get(kind, ())
            return {key: None} if nullable else {}
        if name in spelling.BIG and isinstance(value, int):
            return {key: {"$big": str(value)}}
        return {key: self.encode(value)}

    def handle(self, value: object) -> dict[str, object]:
        """An object with methods: what can be read off it without ``await`` goes along."""
        ref = self.keep(value)
        kind = type(value)
        members = [name for name in dir(kind) if not name.startswith("_")]
        data: dict[str, object] = {}
        owner = spelling.owner(value)
        for name in members:
            read_by_call = (owner, name) in spelling.READ_BY_CALL
            if not read_by_call and not isinstance(inspect.getattr_static(kind, name), property):
                continue
            try:
                found: object = getattr(value, name)
                if read_by_call and callable(found):
                    found = found()
            except BeyondError as error:
                data[spelling.camel(name)] = {"$throws": self.error(error)}
                continue
            if (kind.__name__.removeprefix("Async"), name) in spelling.HIDEABLE:
                hidden = self.encode(found)
                data[spelling.camel(name)] = (
                    {"visible": True, **hidden} if is_map(hidden) else {"visible": False}
                )
                continue
            if not _is_data(found):
                continue  # a property that is an object with methods is a path, not data
            entry = self.member(name, found, type(value).__name__)
            if not entry:
                data[spelling.camel(name)] = {"$undefined": True}
            else:
                data.update(entry)
        shown: dict[str, object] = {
            "$ref": ref,
            "has": [spelling.camel(name) for name in members],
            "data": data,
            "unprinted": _unprinted(owner, data),
            "repr": repr(value),
            "disposable": hasattr(kind, "__aexit__") or hasattr(kind, "__exit__"),
        }
        if _is_sequence(value):
            shown["items"] = [self.encode(item) for item in value]
        url: object = getattr(value, "url", None)
        if callable(url):
            shown["urls"] = self.urls(ref, value, url)
        return shown

    def urls(self, ref: str, value: object, url: Callable[..., object]) -> dict[str, object]:
        """``url(port)`` is the one call read without ``await``: its answers, ahead of time."""
        ports = self._ports.setdefault(ref, set())
        state: object = getattr(value, "state", None)
        found: object = getattr(state, "http_ports", ())
        if is_list(found):
            ports.update(port for port in found if isinstance(port, int))

        def ask(*port: int) -> dict[str, object]:
            try:
                return {"url": url(*port)}
            except BeyondError as error:
                return {"$throws": self.error(error)}

        return {
            "default": ask(),
            "ports": {str(port): ask(port) for port in ports},
            "other": ask(65535),  # a port nobody publishes
        }

    def error(self, error: BeyondError) -> dict[str, object]:
        fields: dict[str, object] = {"retryable": error.retryable}
        shown: dict[str, object] = vars(error)
        for name, value in shown.items():
            if not name.startswith("_"):
                fields.update(self.member(name, value))
        return {"code": error.code, "message": str(error), "fields": fields}
