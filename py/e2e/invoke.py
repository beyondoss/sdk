"""Finds the method a call names on ``beyond_sdk`` and calls it, spelled for Python."""

import inspect
from collections.abc import AsyncIterator, Iterable, Iterator, Mapping
from typing import Final, get_type_hints

import msgspec
import spelling
import values

import beyond_sdk

#: The classes whose class methods are the default client's collections.
CLASSES: Final = {
    "sandboxes": "Sandbox",
    "snapshots": "Snapshot",
    "volumes": "Volume",
    "templates": "Template",
    "builds": "Build",
}

#: A list is over.
DONE: Final = object()


class UnknownMethodError(Exception):
    """A name the Python SDK does not have."""


class Stream:
    """Bytes of a context manager entered during the call."""

    def __init__(self, held: object) -> None:
        self.held = held


class Paged:
    """A list whose filter named ``after`` or ``limit``, which Python gives to ``page()``."""

    def __init__(self, pager: object, after: object, limit: object) -> None:
        self._pager = pager
        self._after = after
        self._limit = limit

    def page(self, *, after: object = None, limit: object = None) -> object:
        page: object = getattr(self._pager, "page")  # noqa: B009
        assert callable(page)
        return page(after=after or self._after, limit=limit or self._limit)

    def __iter__(self) -> Iterator[object]:
        after = self._after
        while True:
            page = self.page(after=after)
            yield from _items(page)
            after = getattr(page, "next")  # noqa: B009
            if after is None:
                return

    async def __aiter__(self) -> AsyncIterator[object]:
        after = self._after
        while True:
            coroutine = self.page(after=after)
            assert inspect.isawaitable(coroutine)
            page: object = await coroutine
            for item in _items(page):
                yield item
            after = getattr(page, "next")  # noqa: B009
            if after is None:
                return


def _items(page: object) -> Iterable[object]:
    found: object = getattr(page, "items")  # noqa: B009
    assert values.is_list(found)
    return found


def member(target: object, name: str) -> object:
    try:
        found: object = getattr(target, name)
    except AttributeError:
        raise UnknownMethodError(f"{type(target).__name__} has no {name}") from None
    return found


async def awaited(value: object) -> object:
    if inspect.isawaitable(value):
        found: object = await value
        return found
    return value


def _invoke(target: object, name: str, *args: object) -> object:
    found = member(target, name)
    assert callable(found)
    made: object = found(*args)
    return made


class Calls:
    """The calls on one side of the SDK: ``blocking`` is the sync one."""

    def __init__(self, marks: values.Marks, *, blocking: bool) -> None:
        self.marks = marks
        self.blocking = blocking
        self.default: object = None
        #: What iterating a context manager entered, by the id of the object iterated.
        self._entered: dict[int, tuple[object, object]] = {}

    def kind(self, name: str) -> object:
        found: object = getattr(beyond_sdk, name if self.blocking else f"Async{name}")
        return found

    def _default_client(self) -> object:
        if self.default is None:
            self.default = beyond_sdk.Beyond() if self.blocking else beyond_sdk.AsyncBeyond()
        return self.default

    async def invoke(self, path: list[str], args: list[object], target: object) -> object:
        match path:
            case ["$dispose"]:
                return await awaited(_invoke(target, "__aexit__", None, None, None))
            case ["$iter"]:
                if hasattr(target, "__aiter__"):
                    return _invoke(target, "__aiter__")
                held = await awaited(_invoke(target, "__aenter__"))
                iterator = _invoke(held, "__aiter__")
                self._entered[id(iterator)] = (iterator, target)
                return iterator
            case ["$next"]:
                try:
                    return await awaited(_invoke(target, "__anext__"))
                except StopAsyncIteration:
                    await self._leave(target)
                    return DONE
            case ["$close"]:
                close: object = getattr(target, "aclose", None)
                if callable(close) and id(target) not in self._entered:
                    await awaited(close())
                await self._leave(target)
                return None
            case _:
                made, owner, name = self.method(path, args, target)
                made = await awaited(made)
                if (owner, name) in spelling.BYTE_STREAMS:
                    held = await awaited(_invoke(made, "__aenter__"))
                    iterator = _invoke(held, "__aiter__")
                    self._entered[id(iterator)] = (iterator, made)
                    return Stream(iterator)
                return made

    async def _leave(self, iterator: object) -> None:
        entered = self._entered.pop(id(iterator), None)
        if entered is not None:
            await awaited(_invoke(entered[1], "__aexit__", None, None, None))

    def invoke_blocking(self, path: list[str], args: list[object], target: object) -> object:
        match path:
            case ["$dispose"]:
                return _invoke(target, "__exit__", None, None, None)
            case ["$iter"]:
                if hasattr(target, "__iter__"):
                    return _invoke(target, "__iter__")
                iterator = _invoke(_invoke(target, "__enter__"), "__iter__")
                self._entered[id(iterator)] = (iterator, target)
                return iterator
            case ["$next"]:
                try:
                    return _invoke(target, "__next__")
                except StopIteration:
                    self._leave_blocking(target)
                    return DONE
            case ["$close"]:
                close: object = getattr(target, "close", None)
                if callable(close) and id(target) not in self._entered:
                    close()
                self._leave_blocking(target)
                return None
            case _:
                made, owner, name = self.method(path, args, target)
                if (owner, name) in spelling.BYTE_STREAMS:
                    iterator = _invoke(_invoke(made, "__enter__"), "__iter__")
                    self._entered[id(iterator)] = (iterator, made)
                    return Stream(iterator)
                return made

    def _leave_blocking(self, iterator: object) -> None:
        entered = self._entered.pop(id(iterator), None)
        if entered is not None:
            _invoke(entered[1], "__exit__", None, None, None)

    def method(
        self, path: list[str], args: list[object], target: object
    ) -> tuple[object, str, str]:
        """Calls the method. Also gives the names the tables know it by."""
        *way, last = [spelling.snake(name) for name in path]
        for index, name in enumerate(way):
            if target is None:  # ``beyond``, the default client
                target = self.kind(CLASSES[name]) if name in CLASSES else self._default_client()
                if name in CLASSES:
                    continue
            if name == "api" and index == len(way) - 1:
                return self.operation(target, path[-1], args), "", ""
            target = member(target, name)
        if target is None:
            target = self._default_client()
        owner = spelling.owner(target)
        if inspect.isclass(target):
            last = spelling.ON_CLASS.get(last, last)
        last = spelling.METHODS.get((owner, last), last)
        found = member(target, last)
        assert callable(found)
        return self._call(found, args, owner, last), owner, last

    def _call(self, found: spelling.Method, args: list[object], owner: str, name: str) -> object:
        parameters = inspect.signature(found).parameters.values()
        rest = list(args)
        if (owner, name) in spelling.ONE_COMMAND and rest and isinstance(rest[0], str):
            more: object = rest[1] if len(rest) > 1 else list[object]()
            if values.is_list(more):
                rest[:2] = [[rest[0], *more]]
        positional = [
            values.argument(parameter.name, rest.pop(0), self.marks)
            for parameter in parameters
            if parameter.kind == parameter.POSITIONAL_OR_KEYWORD and rest
        ]
        kwargs: dict[str, object] = {}
        for by_place in spelling.BY_PLACE.get((owner, name), ()):
            if rest:
                kwargs[by_place] = values.argument(by_place, rest.pop(0), self.marks)
        for extra in rest:
            assert values.is_map(extra)
            kwargs.update(self._keywords(extra, owner, name))
        taken = {p.name for p in parameters}
        after = None if "after" in taken or name == "page" else kwargs.pop("after", None)
        limit = None if "limit" in taken or name == "page" else kwargs.pop("limit", None)
        made: object = found(*positional, **kwargs)
        return made if after is None and limit is None else Paged(made, after, limit)

    def _keywords(self, given: Mapping[str, object], owner: str, name: str) -> dict[str, object]:
        respelled = spelling.OPTIONS.get((owner, name), {})
        found: dict[str, object] = {}
        for key, value in given.items():
            if (owner, name) in spelling.TEXT and key == "encoding" and value == "utf8":
                found["text"] = True
                continue
            spelled, held = values.option(respelled.get(key, key), value, self.marks)
            found[spelled] = held
        return found

    def operation(self, client: object, verb: str, args: list[object]) -> object:
        """``beyond.api.GET(path, { params, body })``."""
        path = str(args[0])
        given: object = args[1] if len(args) > 1 else dict[str, object]()
        init = values.plain(given, self.marks)
        assert values.is_map(init)
        if (verb, path) not in spelling.OPERATIONS:
            raise UnknownMethodError(f"beyond.api has no entry for {verb} {path} in spelling.py")
        group, name = spelling.OPERATIONS[verb, path]
        found = member(member(member(client, "api"), group), name)
        assert callable(found)
        params = init.get("params", {})
        assert values.is_map(params)
        in_path, query, header = (params.get(k, {}) for k in ("path", "query", "header"))
        assert values.is_map(in_path) and values.is_map(query) and values.is_map(header)
        # By name: an ID or the body is positional in some methods and a keyword in others.
        named = dict(in_path)
        if "body" in init:
            named["body"] = msgspec.convert(init["body"], get_type_hints(found)["body"])
        # ``hash_`` is ``hash``, spelled around the builtin.
        parameters = inspect.signature(found).parameters.values()
        spelled = {p.name.rstrip("_"): p for p in parameters}
        placed = [
            named.pop(name)
            for name, p in spelled.items()
            if p.kind == p.POSITIONAL_OR_KEYWORD and name in named
        ]
        named = {spelled[name].name: value for name, value in named.items()}
        kwargs = {spelling.snake(k.replace("-", "_")): v for k, v in {**query, **header}.items()}
        made: object = found(*placed, **kwargs, **named)
        return made
