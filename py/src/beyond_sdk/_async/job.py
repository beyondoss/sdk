"""One job: the engine's handle, which alone reconnects, with our errors and checks around it."""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from contextlib import nullcontext, suppress
from functools import partial
from types import TracebackType
from typing import Generic, Literal, Self, overload

import beyond_execd as execd
from beyond_execd import (
    Chunk,
    Collected,
    Gaps,
    JobEnd,
    JobInfo,
    Notify,
    Reconnecting,
    SignalName,
    StdinWritten,
    Survivor,
)

from beyond_sdk._async.guest import AsyncGuest, AsyncTranslated
from beyond_sdk._async.polling import AsyncCall, T
from beyond_sdk._command_checks import check_flag, output_tail
from beyond_sdk._engine_errors import change_error
from beyond_sdk._handle import SDKHandle
from beyond_sdk._job_checks import (
    STDIN_PIECE,
    collect_limit,
    failed,
    gave_up,
    input_bytes,
    job_failed,
    too_much_output,
)
from beyond_sdk._models.times import Duration
from beyond_sdk.errors import BeyondError, ProtocolError

#: How much of the end of a failed job's output is read for its error.
_TAIL_READ = 4096


class AsyncOutput(SDKHandle, Generic[T]):
    """A job's output as it comes, iterated once.

    Leaving the loop or the ``with`` block stops reading. The job runs on.
    """

    _reading: execd.AsyncReading[T]
    _chunks: AsyncTranslated[T]

    @classmethod
    def _from_sdk(cls, reading: execd.AsyncReading[T], guest: AsyncGuest) -> Self:
        made = cls.__new__(cls)
        made._reading = reading
        made._chunks = AsyncTranslated(reading, guest)
        return made

    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> T:
        return await anext(self._chunks)

    async def aclose(self) -> None:
        """Stop reading and close the connection. The job runs on."""
        await self._reading.aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.aclose()


class AsyncJobStdin(SDKHandle):
    """A job's stdin, as ``job.stdin``.

    ``write`` takes input of any size and waits until the program has room for it, as a pipe does:
    if the program never reads, stop the job. Write from one place: two large writes made at once
    can mix.
    """

    _guest: AsyncGuest
    _job_id: str
    _stdin: execd.AsyncJobStdin

    @classmethod
    def _from_sdk(cls, guest: AsyncGuest, job_id: str, stdin: execd.AsyncJobStdin) -> Self:
        made = cls.__new__(cls)
        made._guest = guest
        made._job_id = job_id
        made._stdin = stdin
        return made

    async def _change(self, work: AsyncCall[T]) -> T:
        try:
            return await work()
        except execd.ExecdError as error:
            raise change_error(
                error,
                self._guest.error_context(),
                f"the input for job {self._job_id}",
                "Ask stdin.position() how much arrived before writing again.",
                job_id=self._job_id,
            ) from error

    async def write(self, data: bytes | str) -> None:
        """Send input to the program.

        Args:
            data: Bytes, or text sent as UTF-8.

        Raises:
            StdinClosedError: The job takes no more input.
            OutcomeUnknownError: No answer says how much arrived.
        """
        try:
            raw = input_bytes(data)
        finally:
            data = b""
        try:
            for at in range(0, len(raw) or 1, STDIN_PIECE):
                await self._change(partial(self._stdin.write, raw[at : at + STDIN_PIECE]))
        finally:
            raw = b""

    async def close(self) -> None:
        r"""Close stdin: the program reads the end of its input.

        A terminal has no end of input: write ``"\x04"``, Ctrl-D, instead.

        Raises:
            BadInputError: The job is on a terminal.
        """
        await self._change(self._stdin.close)

    async def write_at(self, at: int, data: bytes | str, *, eof: bool = False) -> StdinWritten:
        """Send input at a position of your own, so that sending it again is safe.

        Bytes the job already has are skipped. One call is one request, so its size is limited.

        Args:
            at: The position in the job's input of the first byte of ``data``.
            data: Bytes, or text sent as UTF-8.
            eof: Close stdin after it. Left out, it stays open.

        Returns:
            How much input the job has taken, and whether stdin is closed.

        Raises:
            GapError: The bytes before ``at`` never came.
            StdinClosedError: The job takes no more input.
        """
        try:
            raw = input_bytes(data)
        finally:
            data = b""
        try:
            return await self._change(partial(self._stdin.write_at, at, raw, eof=eof))
        finally:
            raw = b""

    async def position(self) -> int:
        """Ask how many bytes of input the job has taken.

        Returns:
            The position.
        """
        async with self._guest.translating():
            return await self._stdin.position()


class AsyncJob(SDKHandle):
    """A job in a sandbox: a ``PipedJob`` or a ``PtyJob``.

    The job belongs to the sandbox. It outlives your program, and no reading stops it; ``kill``
    does. A job that is running keeps the sandbox awake, and billed. A server can sleep while
    nobody uses it, and the next request to its port wakes it. A dropped connection is opened
    again where it stopped, with no output lost or doubled.
    """

    _guest: AsyncGuest
    _job: execd.AsyncJob

    def _bind(self, guest: AsyncGuest, job: execd.AsyncJob) -> None:
        self._guest = guest
        self._job = job

    def __repr__(self) -> str:
        return f"{type(self).__name__}(id={self.id!r}, scope={self.scope!r})"

    @property
    def terminal(self) -> bool:
        """Whether it is on a terminal. ``isinstance(job, PtyJob)`` is what narrows its type."""
        return False

    @property
    def id(self) -> str:
        """The job's ID, which ``jobs.get`` takes."""
        return self._job.id

    @property
    def scope(self) -> str:
        """The scope the job is in."""
        return self._job.scope

    @property
    def pid(self) -> int:
        """The job's process group; 0 for a handle from ``get`` or ``resume``."""
        return self._job.pid

    @property
    def position(self) -> int:
        """The furthest byte of the output this handle has given.

        It is the number ``mark_seen`` and ``offset=`` take. To save your place and come back to it
        with ``jobs.resume``, use ``cursor``.
        """
        return self._job.position

    @property
    def cursor(self) -> str:
        """Where this handle has read to, as a string to save and give to ``jobs.resume``.

        It names the job too. For a byte offset, as ``mark_seen`` and ``offset=`` take, use
        ``position``.
        """
        with self._guest.translating_now():
            return self._job.cursor

    @property
    def stdin(self) -> AsyncJobStdin:
        """The job's input. A job on pipes has one only when started with ``stdin=True``."""
        return AsyncJobStdin._from_sdk(self._guest, self.id, self._job.stdin)

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Stops a job started with ``hold=True`` and not kept. Any other job runs on."""
        async with self._guest.translating():
            await self._job.__aexit__(exc_type, error, traceback)

    @overload
    def output(
        self,
        *,
        text: Literal[False] = False,
        offset: int | Literal["seen"] | None = None,
        gaps: Gaps = "report",
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> AsyncOutput[Chunk[bytes]]: ...

    @overload
    def output(
        self,
        *,
        text: Literal[True],
        offset: int | Literal["seen"] | None = None,
        gaps: Gaps = "report",
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> AsyncOutput[Chunk[str]]: ...

    def output(
        self,
        *,
        text: bool = False,
        offset: int | Literal["seen"] | None = None,
        gaps: Gaps = "report",
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> AsyncOutput[Chunk[bytes]] | AsyncOutput[Chunk[str]]:
        """Read the job's output as it comes, to its end.

        Args:
            text: Give ``str``; offsets stay byte offsets. Left out, ``bytes``.
            offset: The byte to start at, or ``"seen"`` for what ``mark_seen`` recorded. Left out,
                this handle's ``position``.
            gaps: ``"error"`` raises when output was lost. Left out, ``"report"``: it is counted in
                ``chunk.dropped``.
            heartbeat: How often the sandbox says it is there, in seconds. Left out, its default.
            on_reconnecting: Called on each attempt to reconnect. Left out, nothing is.

        Returns:
            The chunks, to be iterated once.

        Raises:
            OutputLostError: Output was lost and ``gaps="error"``.
            JobNotFoundError: The job was removed.

        Example:
            ```python
            async for chunk in job.output(text=True):
                print(chunk.data, end="")
            ```
        """
        with self._guest.translating_now():
            if text:
                decoded = self._job.output(
                    text=True,
                    offset=offset,
                    gaps=gaps,
                    heartbeat=heartbeat,
                    on_reconnecting=on_reconnecting,
                )
                return AsyncOutput[Chunk[str]]._from_sdk(decoded, self._guest)
            raw = self._job.output(
                offset=offset, gaps=gaps, heartbeat=heartbeat, on_reconnecting=on_reconnecting
            )
            return AsyncOutput[Chunk[bytes]]._from_sdk(raw, self._guest)

    async def wait(
        self,
        *,
        check: bool = False,
        timeout: Duration | None = None,
        remove: bool = False,
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> JobEnd:
        """Wait for the job to end. It takes no output and never stops the job.

        Args:
            check: Raise when it does not exit 0. Left out, the result says.
            timeout: How long to wait; the job runs on past it. Left out, or ``math.inf``: no limit.
            remove: Delete the job once it has ended. Left out, it stays.
            heartbeat: How often the sandbox says it is there, in seconds. Left out, its default.
            on_reconnecting: Called on each attempt to reconnect. Left out, nothing is.

        Returns:
            How the job ended.

        Raises:
            CommandFailedError: ``check`` is set and it did not exit 0.
            WaitTimeoutError: ``timeout`` passed.
            JobNotFoundError: The job was removed.

        Example:
            ```python
            await build.wait(check=True, timeout=600)
            ```
        """
        check_flag("check", check)
        check_flag("remove", remove)
        started = time.monotonic()
        async with self._guest.translating():
            try:
                # A checked job's output is read for its error, so it is removed after that.
                end = await self._job.wait(
                    timeout=timeout,
                    remove=remove and not check,
                    heartbeat=heartbeat,
                    on_reconnecting=on_reconnecting,
                )
            except execd.WaitTimeoutError as error:
                what = f"job {self.id} to end"
                raise gave_up(what, time.monotonic() - started) from error
        if check:
            failure = job_failed(self.id, end, await self._tail()) if failed(end) else None
            if remove:
                # Why the job failed matters more than that it could not be removed.
                with suppress(BeyondError) if failure is not None else nullcontext():
                    await self.remove()
            if failure is not None:
                raise failure
        return end

    async def _tail(self) -> str | None:
        """The end of an ended job's output, or ``None`` when it cannot be read.

        The job's failure is what matters then. No handle of the caller's moves.

        Returns:
            The text, or ``None``.
        """
        try:
            info = await self._job.info()
            reader = await self._guest.engine.jobs.resume(self._job.cursor)
            start = max(info.output_start, info.output_end - _TAIL_READ)
            data = bytearray()
            async with reader.output(offset=start) as chunks:
                async for chunk in chunks:
                    data += chunk.data
        except execd.ExecdError:
            return None
        return output_tail(bytes(data))

    @overload
    async def collect(
        self,
        *,
        text: Literal[False] = False,
        check: bool = False,
        max_bytes: int | None = None,
        timeout: Duration | None = None,
        remove: bool = False,
        offset: int | None = None,
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> Collected[bytes]: ...

    @overload
    async def collect(
        self,
        *,
        text: Literal[True],
        check: bool = False,
        max_bytes: int | None = None,
        timeout: Duration | None = None,
        remove: bool = False,
        offset: int | None = None,
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> Collected[str]: ...

    async def collect(
        self,
        *,
        text: bool = False,
        check: bool = False,
        max_bytes: int | None = None,
        timeout: Duration | None = None,
        remove: bool = False,
        offset: int | None = None,
        heartbeat: Duration | None = None,
        on_reconnecting: Callable[[Reconnecting], object] | None = None,
    ) -> Collected[bytes] | Collected[str]:
        """Read the rest of the output and wait for the end.

        Args:
            text: Give ``str``. Left out, ``bytes``.
            check: Raise when it does not exit 0. Left out, ``end`` says.
            max_bytes: The most output to hold. Left out, 16 MiB.
            timeout: How long to wait; the job runs on past it. Left out, or ``math.inf``: no limit.
            remove: Delete the job once everything was taken. Left out, it stays.
            offset: The byte to start at. Left out, this handle's ``position``.
            heartbeat: How often the sandbox says it is there, in seconds. Left out, its default.
            on_reconnecting: Called on each attempt to reconnect. Left out, nothing is.

        Returns:
            The output and how the job ended.

        Raises:
            OutputTooLargeError: There is more than ``max_bytes``. The job is not removed.
            WaitTimeoutError: ``timeout`` passed.
            CommandFailedError: ``check`` is set and it did not exit 0.

        Example:
            ```python
            done = await job.collect(text=True)
            print(done.end, done.stdout)
            ```
        """
        check_flag("check", check)
        most = collect_limit(max_bytes)
        started = time.monotonic()
        async with self._guest.translating():
            try:
                got = await self._job.collect(
                    text=text,
                    max_bytes=most,
                    timeout=timeout,
                    remove=remove,
                    offset=offset,
                    heartbeat=heartbeat,
                    on_reconnecting=on_reconnecting,
                )
            except execd.OutputTooLargeError as error:
                raise too_much_output(self.id, most) from error
            except execd.WaitTimeoutError as error:
                what = f"job {self.id} to end"
                raise gave_up(what, time.monotonic() - started) from error
        if check and failed(got.end):
            end = got.output[-_TAIL_READ:]
            tail = output_tail(end.encode() if isinstance(end, str) else end)
            raise job_failed(self.id, got.end, tail)
        return got

    @overload
    async def wait_for_output(self, pattern: str, *, timeout: Duration | None = None) -> str: ...

    @overload
    async def wait_for_output(
        self, pattern: re.Pattern[str], *, timeout: Duration | None = None
    ) -> re.Match[str]: ...

    async def wait_for_output(
        self, pattern: str | re.Pattern[str], *, timeout: Duration | None = None
    ) -> str | re.Match[str]:
        """Wait until the job has printed ``pattern`` on stdout or stderr.

        It reads from the oldest output still kept, so a line printed before the call counts. It
        never stops the job. A string is found however the output is cut. A compiled pattern is
        matched as output arrives, and a very long match may be missed. A terminal's output is raw,
        escape codes and carriage returns included, so don't match from the start of a line. When
        the output is not yours, use a string: a pattern with nested repeats can hang your program.

        Args:
            pattern: A string, or a compiled pattern over ``str``.
            timeout: How long to wait; the job runs on past it. Left out, or ``math.inf``: no limit.

        Returns:
            The string, or the match of the compiled pattern.

        Raises:
            EndedBeforeOutputError: The job ended first. It carries the end of the output.
            WaitTimeoutError: ``timeout`` passed.

        Example:
            ```python
            await server.wait_for_output("listening", timeout=30)
            ```
        """
        started = time.monotonic()
        async with self._guest.translating():
            try:
                return await self._job.wait_for_output(pattern, timeout=timeout)
            except execd.WaitTimeoutError as error:
                shown = pattern if isinstance(pattern, str) else pattern.pattern
                what = f"job {self.id} to print {shown[:200]!r}"
                raise gave_up(what, time.monotonic() - started) from error

    async def info(self) -> JobInfo:
        """Ask for the job as the sandbox has it now.

        Returns:
            Its state and what it was started with.

        Raises:
            JobNotFoundError: The job was removed.
        """
        async with self._guest.translating():
            return await self._job.info()

    async def _change(self, what: str, hint: str, work: AsyncCall[T]) -> T:
        """A request that changes the job and is not sent again by the SDK."""
        try:
            return await work()
        except execd.ExecdError as error:
            raise change_error(
                error, self._guest.error_context(), what, hint, job_id=self.id
            ) from error

    async def kill(
        self, *, grace: Duration | None = None, remove: bool = False
    ) -> tuple[Survivor, ...]:
        """Stop the job and what it started: SIGTERM, a grace period, then SIGKILL.

        A job that has ended or is gone is left as it is.

        Args:
            grace: The time between the two signals. Left out, the sandbox's default.
            remove: Delete the job and its output too. Left out, it stays.

        Returns:
            What survived. Empty when everything stopped.

        Raises:
            OutcomeUnknownError: No answer says whether it was stopped.
        """
        check_flag("remove", remove)
        return await self._change(
            f"the stop of job {self.id}",
            "Read the job with info() before stopping it again.",
            partial(self._job.kill, grace=grace, remove=remove),
        )

    async def send_signal(self, name: SignalName) -> bool:
        """Send one signal to the job's process group.

        Args:
            name: The signal's name, such as ``"SIGINT"``.

        Returns:
            ``False`` if the job was not running.

        Raises:
            OutcomeUnknownError: No answer says whether it was sent.
        """
        return await self._change(
            f"the {name} sent to job {self.id}",
            "Check what the signal does in that job before sending it again.",
            partial(self._job.send_signal, name),
        )

    async def remove(self) -> None:
        """Delete an ended job and its output. A job that is not there is no error.

        Raises:
            JobRunningError: The job is running: stop it first.
        """
        async with self._guest.translating():
            await self._job.remove()

    async def keep(
        self,
        *,
        num: int | None = None,
        kind: str | None = None,
        seen: int | None = None,
        notify: Notify | None = None,
    ) -> None:
        """Keep the job for good. A job started with ``hold=True`` then outlives its handle.

        Args:
            num: A number of yours for it. Left out, as it was.
            kind: A kind of yours for it. Left out, as it was.
            seen: The byte of the output a person has been shown up to. Left out, as it was.
            notify: Where the sandbox reports its changes. Left out, nowhere.
        """
        try:
            async with self._guest.translating():
                await self._job.keep(num=num, kind=kind, seen=seen, notify=notify)
        finally:
            notify = None  # its token stays out of a traceback's locals

    async def mark_seen(self, offset: int) -> None:
        """Record how far a person has been shown the output.

        Args:
            offset: The byte after what was shown.
        """
        async with self._guest.translating():
            await self._job.mark_seen(offset)


class AsyncPipedJob(AsyncJob):
    """A job on pipes: stdout and stderr apart."""

    @classmethod
    def _from_sdk(cls, guest: AsyncGuest, job: execd.AsyncPipedJob) -> Self:
        made = cls.__new__(cls)
        made._bind(guest, job)
        return made

    @property
    def terminal(self) -> Literal[False]:
        """Always ``False``."""
        return False


class AsyncPtyJob(AsyncJob):
    """A job on a terminal: its output is one stream, ``"pty"``, and stdin is what is typed."""

    _pty: execd.AsyncPtyJob

    @classmethod
    def _from_sdk(cls, guest: AsyncGuest, job: execd.AsyncPtyJob) -> Self:
        made = cls.__new__(cls)
        made._bind(guest, job)
        made._pty = job
        return made

    @property
    def terminal(self) -> Literal[True]:
        """Always ``True``."""
        return True

    async def resize(self, cols: int, rows: int) -> None:
        """Set the terminal's size.

        Args:
            cols: The width in characters.
            rows: The height in lines.
        """
        async with self._guest.translating():
            await self._pty.resize(cols, rows)


def job_handle(guest: AsyncGuest, job: execd.AsyncJob) -> AsyncPipedJob | AsyncPtyJob:
    """Our handle of the engine's."""
    if isinstance(job, execd.AsyncPtyJob):
        return AsyncPtyJob._from_sdk(guest, job)
    if isinstance(job, execd.AsyncPipedJob):
        return AsyncPipedJob._from_sdk(guest, job)
    msg = f"The engine gave a job of a kind this version does not know: {type(job).__name__}."
    raise ProtocolError(msg)
