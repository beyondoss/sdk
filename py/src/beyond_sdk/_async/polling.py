"""Reading until a state is reached, under one time limit. The API is not hammered meanwhile."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Protocol, TypeVar

from beyond_sdk._deadline import OUTAGE, Deadline, got_no_answer
from beyond_sdk._io_async import sleep
from beyond_sdk.errors import BeyondError, ProtocolError

T = TypeVar("T")


T_co = TypeVar("T_co", covariant=True)


class AsyncCall(Protocol[T_co]):
    async def __call__(self) -> T_co: ...


class AsyncDeadlineCall(Protocol[T_co]):
    """A call that ends by a deadline."""

    async def __call__(self, deadline: Deadline) -> T_co: ...


class AsyncHeldRead(Protocol):
    async def __call__(self, *, hold: bool) -> object: ...


async def poll(deadline: Deadline, done: AsyncCall[bool]) -> None:
    """Asks ``done`` until it says yes, pausing longer each time."""
    delay = 0.2
    while not await done():
        await sleep(deadline.clamp(delay))
        delay = min(delay * 1.5, 2.0)


async def read_until_answered(deadline: Deadline, read: AsyncCall[T]) -> T:
    """Repeats a read until it is answered.

    No answer says nothing about what is waited for, so it ends a wait only when there is none for
    ``OUTAGE``.

    Returns:
        What the read returns.
    """
    began = time.monotonic()
    delay = 0.2
    while True:
        try:
            return await read()
        except BeyondError as error:
            if (
                deadline.passed
                or not got_no_answer(error)
                or isinstance(error, ProtocolError)
                or time.monotonic() - began > OUTAGE
            ):
                raise
        await sleep(deadline.clamp(delay))
        delay = min(delay * 1.5, 2.0)


async def poll_while(deadline: Deadline, waiting: Callable[[], bool], read: AsyncHeldRead) -> None:
    """Reads until ``waiting`` is false.

    The server holds each read while it can; once one was not answered, perhaps for too many waits
    open, they go without that.
    """
    hold = True

    async def once() -> None:
        nonlocal hold
        try:
            await read(hold=hold)
        except BeyondError:
            hold = False
            raise

    async def done() -> bool:
        if waiting():
            await read_until_answered(deadline, once)
        return not waiting()

    await poll(deadline, done)
