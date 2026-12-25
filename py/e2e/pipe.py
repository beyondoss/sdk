"""The messages between the driver and the kit."""

import asyncio
import json
import sys
import threading
from typing import Protocol

import httpx2
import msgspec


class Head(msgspec.Struct):
    status: int
    headers: list[tuple[str, str]]


class Reply(msgspec.Struct, tag_field="t", tag="reply"):
    """What the kit's ``fetch`` wants done with the request ``q``."""

    q: int
    #: What it gave. Its body is pulled, a chunk at a time.
    response: Head | None = None
    #: ``connect``: nothing was sent. ``read``: it may have been.
    failed: str | None = None
    message: str = ""
    #: Send it from here, and say what came back.
    native: bool = False
    #: Sending from here failed: raise that error.
    keep: bool = False
    #: With ``native``: the body to send is read from the kit, which may have changed it.
    streamed: bool = False


class Chunk(msgspec.Struct, tag_field="t", tag="chunk"):
    """The next of the body of what the kit's ``fetch`` gave."""

    q: int
    data: str = ""  # base64
    end: bool = False
    failed: str | None = None
    message: str = ""


class PullNative(msgspec.Struct, tag_field="t", tag="pull_native"):
    """The kit reads the next of what came back to a request sent from here."""

    q: int


class DropNative(msgspec.Struct, tag_field="t", tag="drop_native"):
    q: int


class SourceChunk(msgspec.Struct, tag_field="t", tag="source_chunk"):
    """The next of a stream of the test's that the SDK reads."""

    s: str
    data: str = ""  # base64
    end: bool = False
    failed: str | None = None


class PullBody(msgspec.Struct, tag_field="t", tag="pull_body"):
    """The kit reads the next of a request body that is streamed."""

    q: int


Heard = Reply | Chunk | PullNative | DropNative | SourceChunk | PullBody

#: What answers a message about a request or a source.
Answer = Reply | Chunk | SourceChunk | PullBody


class Native(Protocol):
    """An answer to a request sent from here, whose body the kit pulls."""

    def pull(self) -> None: ...

    def close(self) -> None: ...


class Pipe:
    def __init__(self) -> None:
        self.loop = asyncio.get_running_loop()
        self._lock = threading.Lock()
        #: What the kit sent for a request or a source, until it is taken.
        self._inbox: dict[int | str, asyncio.Queue[Answer]] = {}
        self.natives: dict[int, Native] = {}
        self._count = 0

    def send(self, message: dict[str, object]) -> None:
        with self._lock:
            sys.stdout.write(json.dumps(message, allow_nan=False) + "\n")
            sys.stdout.flush()

    def heard(self, message: Heard) -> None:
        match message:
            case PullNative():
                native = self.natives.get(message.q)
                if native is not None:
                    native.pull()
            case DropNative():
                self.drop_native(message.q)
            case Reply() | Chunk() | PullBody():
                self._answer(message.q, message)
            case SourceChunk():
                self._answer(message.s, message)

    def _answer(self, key: int | str, message: "Answer") -> None:
        inbox = self._inbox.get(key)
        if inbox is not None:
            inbox.put_nowait(message)

    def drop_native(self, q: int) -> None:
        native = self.natives.pop(q, None)
        if native is not None:
            native.close()

    def drop(self, q: int) -> None:
        """Done with the answer to ``q``."""
        self._inbox.pop(q, None)
        self.drop_native(q)
        self.send({"t": "drop", "q": q})

    def number(self) -> int:
        with self._lock:
            self._count += 1
            return self._count

    async def ask(
        self, q: int | str, message: dict[str, object], limit: float | None = None
    ) -> "Answer":
        """Sends ``message`` and takes the next thing the kit says about ``q``."""
        inbox = self._inbox.setdefault(q, asyncio.Queue())
        self.send(message)
        try:
            # Not ``wait_for``: Python 3.11's loses a cancel that comes with the answer.
            async with asyncio.timeout(limit):
                return await inbox.get()
        except TimeoutError:
            self.send({"t": "ask_cancel", "q": q})
        except asyncio.CancelledError:
            self.send({"t": "ask_cancel", "q": q})
            raise
        # Raised out here: ``timeout`` chains a ``CancelledError`` to its timeout, which the
        # engine would take for an interrupt. A socket's timeout carries none.
        raise httpx2.ReadTimeout("No answer in time.")

    def ask_blocking(
        self, q: int | str, message: dict[str, object], limit: float | None = None
    ) -> "Answer":
        asked = asyncio.run_coroutine_threadsafe(self.ask(q, message, limit), self.loop)
        return asked.result()
