"""Runs the shared end-to-end tests' calls on ``beyond_sdk``: ``driver.py async|sync``.

One JSON message a line on stdin and stdout; the other end is ``ts/e2e/kit/python``. A call is an
object, the names on the way to a method, and the arguments as TypeScript passed them. Only the
public ``beyond_sdk`` is used, and no method has code of its own here.
"""

import asyncio
import concurrent.futures
import contextvars
import json
import os
import sys
import threading
import warnings
from collections.abc import Callable, Coroutine
from functools import partial
from types import TracebackType
from typing import TextIO

import msgspec
import relay
import spelling
import values
from invoke import CLASSES, DONE, Calls, Stream, UnknownMethodError
from pipe import Heard, Pipe
from sources import AsyncSource, BlockingSource, SourceFailedError

import beyond_sdk


class NewClient(msgspec.Struct, tag_field="t", tag="client"):
    client: str
    options: dict[str, object]
    #: It was given a ``fetch``, which hears every request.
    relay: bool
    env: dict[str, str | None] = {}


class Call(msgspec.Struct, tag_field="t", tag="call"):
    id: int
    #: A reference, a class's name, or ``default``.
    on: str
    path: list[str]
    args: list[object]
    #: The caller's signal was aborted before the call.
    cancelled: bool = False
    #: The environment's changes since the last call: ``None`` unsets.
    env: dict[str, str | None] = {}


class Cancel(msgspec.Struct, tag_field="t", tag="cancel"):
    id: int


Message = NewClient | Call | Cancel | Heard


class Driver:
    def __init__(self, pipe: Pipe, *, blocking: bool) -> None:
        self.pipe = pipe
        self.blocking = blocking
        self.refs = values.Refs()
        self.calls = Calls(self, blocking=blocking)
        self.clients: dict[str, object] = {}
        #: The clients given a ``fetch``, which hears every request.
        self.watched: set[str] = set()
        #: What each referenced answer was a call on, whose state a read of it can change.
        self.parents: dict[str, str] = {}
        self.tasks: dict[int, asyncio.Task[None]] = {}
        self.threads = concurrent.futures.ThreadPoolExecutor(max_workers=64)

    def callback(self, ref: str) -> Callable[[object], None]:
        def call(value: object) -> None:
            self.pipe.send({"t": "event", "callback": ref, "value": self.refs.encode(value)})

        return call

    def source(self, ref: str) -> AsyncSource | BlockingSource:
        return BlockingSource(self.pipe, ref) if self.blocking else AsyncSource(self.pipe, ref)

    def new_client(self, message: NewClient) -> None:
        _apply(message.env)
        kwargs = dict(values.option(key, value, self) for key, value in message.options.items())
        if message.relay:
            self.watched.add(message.client)
        try:
            if self.blocking:
                if message.relay:
                    transport = relay.blocking_relay(self.pipe, message.client)
                    kwargs["http_client"] = _blocking_client(transport)
                made: object = _construct(beyond_sdk.Beyond, kwargs)
            else:
                if message.relay:
                    kwargs["http_client"] = _client(relay.relay(self.pipe, message.client))
                made = _construct(beyond_sdk.AsyncBeyond, kwargs)
        except Exception as error:  # noqa: BLE001  raised again by each call on it
            made = error
        self.clients[message.client] = made

    def start(self, call: Call) -> None:
        origin: str | None = None
        if call.on in self.clients:
            target: object = self.clients[call.on]
            origin = call.on
        elif call.on == "default":
            target = None
        elif call.on in CLASSES.values():
            target = self.calls.kind(call.on)
        else:
            target = self.refs.get(call.on)
            origin = self.refs.origin(call.on)
        _apply(call.env)
        before = values.ORIGIN.set(origin)
        # The task, and all it starts, keeps the origin it was made with.
        self.tasks[call.id] = self.pipe.loop.create_task(self.answer(call, target))
        values.ORIGIN.reset(before)

    async def _run(self, call: Call, target: object) -> object:
        if self.blocking:
            work = partial(self.calls.invoke_blocking, call.path, call.args, target)
            context = contextvars.copy_context()
            return await self.pipe.loop.run_in_executor(self.threads, context.run, work)
        task = self.pipe.loop.create_task(self.calls.invoke(call.path, call.args, target))
        if call.cancelled:
            task.cancel()  # before it has started, so none of the call runs
        return await task

    def _encoded(self, call: Call, value: object) -> object:
        if isinstance(value, Stream):
            return {"$stream": self.refs.keep(value.held)}
        made = self.refs.encode(value)
        if call.on.startswith("o") or call.on in self.clients:
            match made:
                case {"$ref": str(ref)} if ref != call.on:
                    self.parents.setdefault(ref, call.on)
                case _:
                    pass
        return made

    def _changed(self, on: str) -> list[object]:
        """The object a call was made on, and those it came from, as they are now."""
        changed: list[object] = []
        while on.startswith("o"):
            changed.append(self.refs.encode(self.refs.get(on)))
            on = self.parents.get(on, "")
        return changed

    async def answer(self, call: Call, target: object) -> None:
        message: dict[str, object] = {"t": "answer", "id": call.id}
        try:
            if isinstance(target, Exception):
                raise target  # the client could not be made
            value = await self._run(call, target)
            if value is DONE:
                message["done"] = True
            else:
                message["value"] = self._encoded(call, value)
        except beyond_sdk.BeyondError as error:
            message["error"] = self.refs.error(error)
        except SourceFailedError as error:
            message["source"] = error.ref
        except asyncio.CancelledError:
            message["cancelled"] = True
        except TypeError as error:
            # Python's way to refuse an unknown option, which TypeScript refuses as bad_input.
            if "unexpected keyword argument" in str(error):
                refused = beyond_sdk.errors.BadInputError(_as_passed(str(error), call))
                message["error"] = self.refs.error(refused)
            else:
                message["crash"] = f"TypeError: {error}"
        except UnknownMethodError as error:
            message["unknown"] = str(error)
        except Exception as error:  # noqa: BLE001  the test must see whatever it was
            message["crash"] = f"{type(error).__name__}: {error}"
        finally:
            self.tasks.pop(call.id, None)
        message["self"] = self._changed(call.on)
        self.pipe.send(message)


def _as_passed(message: str, call: Call) -> str:
    """The refusal with each name as the test wrote it, its unit back on."""
    for given in call.args:
        for key in given if values.is_map(given) else ():
            for suffix in spelling.UNITS:
                name = spelling.snake(key.removesuffix(suffix))
                if key.endswith(suffix) and message.endswith(f": {name}"):
                    return message.removesuffix(name) + key
    return message


def _apply(env: dict[str, str | None]) -> None:
    for name, value in env.items():
        if value is None:
            os.environ.pop(name, None)
        else:
            os.environ[name] = value


def _construct(kind: Callable[..., object], kwargs: dict[str, object]) -> object:
    return kind(**kwargs)


def _client(transport: relay.Relay) -> object:
    import httpx2

    return httpx2.AsyncClient(transport=transport)


def _blocking_client(transport: relay.BlockingRelay) -> object:
    import httpx2

    return httpx2.Client(transport=transport)


def _warnings(pipe: Pipe, refs: values.Refs) -> None:
    def show(
        message: Warning | str,
        category: type[Warning],
        filename: str,
        lineno: int,
        file: TextIO | None = None,
        line: str | None = None,
    ) -> None:
        shown: dict[str, object] = {}
        if isinstance(message, Warning):
            for name, value in vars(message).items():
                shown.update(refs.member(name, value))
        pipe.send(
            {"t": "warning", "name": category.__name__, "message": str(message), "fields": shown}
        )

    warnings.showwarning = show
    warnings.simplefilter("always", beyond_sdk.BeyondCleanupWarning)
    warnings.simplefilter("always", beyond_sdk.BeyondOutputWarning)


def _crashed(
    pipe: Pipe, kind: type[BaseException], error: BaseException, trace: TracebackType | None
) -> None:
    pipe.send({"t": "warning", "name": "DriverError", "message": f"{kind.__name__}: {error}"})
    sys.__excepthook__(kind, error, trace)


def _fatal(loop: asyncio.AbstractEventLoop, context: dict[str, object]) -> None:
    loop.default_exception_handler(context)
    os._exit(1)


class _Unused:
    """A client being checked makes no call, so what it was given is never called."""

    def callback(self, ref: str) -> object:
        return (print, ref)[0]

    def source(self, ref: str) -> object:
        return ref


def check(options: str) -> None:
    """``new Beyond(options)`` refuses at once, so this is asked in a process of its own."""
    given = msgspec.json.decode(options, type=dict[str, object])
    kwargs = dict(values.option(key, value, _Unused()) for key, value in given.items())
    try:
        _construct(beyond_sdk.Beyond, kwargs)
    except TypeError as error:
        refused = beyond_sdk.errors.BadInputError(str(error))
        print(msgspec.json.encode(values.Refs().error(refused)).decode())
    except beyond_sdk.BeyondError as error:
        print(msgspec.json.encode(values.Refs().error(error)).decode())


async def serve(*, blocking: bool) -> None:
    pipe = Pipe()
    driver = Driver(pipe, blocking=blocking)
    relay.intercept(pipe, driver.watched)
    _warnings(pipe, driver.refs)
    # A message that cannot be taken in would leave its caller waiting for good.
    pipe.loop.set_exception_handler(_fatal)
    sys.excepthook = partial(_crashed, pipe)
    ended = asyncio.Event()

    def handle(line: str) -> None:
        # ``json``, not msgspec's: a test sends text with a lone surrogate.
        given: object = json.loads(line)
        message: Message = msgspec.convert(given, Message)
        match message:
            case NewClient():
                driver.new_client(message)
            case Call():
                driver.start(message)
            case Cancel():
                task = driver.tasks.get(message.id)
                if task is not None:
                    # After a reply read just before it has been taken in.
                    pipe.loop.call_soon(task.cancel)
            case _:
                pipe.heard(message)

    def read() -> None:
        for line in sys.stdin:
            pipe.loop.call_soon_threadsafe(handle, line)
        pipe.loop.call_soon_threadsafe(ended.set)

    threading.Thread(target=read, daemon=True).start()
    await ended.wait()


def main() -> None:
    match sys.argv[1:]:
        case ["check", options]:
            check(options)
        case ["async" | "sync" as mode]:
            run: Coroutine[object, None, None] = serve(blocking=mode == "sync")
            asyncio.run(run)
        case _:
            sys.exit("usage: driver.py async|sync|check <options>")


if __name__ == "__main__":
    main()
