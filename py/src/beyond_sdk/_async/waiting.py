"""Waiting for a state under one time limit, and deleting what an unfinished call made.

The API is not hammered meanwhile.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from functools import partial
from typing import Generic, Protocol, TypeVar

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._cleanup import (
    CANCEL_LIMIT,
    ask_again,
    verdict,
    warn_either,
    warn_left,
    warn_unknown,
)
from beyond_sdk._io_async import Flight, sleep, together, unstoppable
from beyond_sdk._retry import may_have_reached, was_never_sent
from beyond_sdk._waiting import (
    OUTAGE,
    Deadline,
    Keyed,
    Known,
    gave_up,
    saying_what_is_left,
    unanswered,
)
from beyond_sdk.errors import BeyondError, ForkFailedError, ProtocolError

T = TypeVar("T")
A = TypeVar("A")
T_co = TypeVar("T_co", covariant=True)


class AsyncCall(Protocol[T_co]):
    async def __call__(self) -> T_co: ...


class AsyncTimed(Protocol[T_co]):
    """A call that ends by a deadline."""

    async def __call__(self, deadline: Deadline) -> T_co: ...


class AsyncReading(Protocol):
    async def __call__(self, *, hold: bool) -> object: ...


async def poll(deadline: Deadline, done: AsyncCall[bool]) -> None:
    """Asks ``done`` until it says yes, pausing longer each time."""
    delay = 0.2
    while not await done():
        await sleep(deadline.pause(delay))
        delay = min(delay * 1.5, 2.0)


async def outlast(deadline: Deadline, read: AsyncCall[T]) -> T:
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
                or not unanswered(error)
                or isinstance(error, ProtocolError)
                or time.monotonic() - began > OUTAGE
            ):
                raise
        await sleep(deadline.pause(delay))
        delay = min(delay * 1.5, 2.0)


async def settle(deadline: Deadline, waiting: Callable[[], bool], read: AsyncReading) -> None:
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
            await outlast(deadline, once)
        return not waiting()

    await poll(deadline, done)


async def send_keyed(
    known: Known,
    keyed: Keyed,
    deadline: Deadline,
    send: AsyncCall[T],
) -> T:
    """Sends a request that carries an idempotency key.

    When it fails without saying that nothing was done, ``known`` keeps how to repeat it.

    Returns:
        What the request returns.
    """
    try:
        answer = await send()
    except BeyondError as error:
        out_of_time = deadline.passed and unanswered(error) and not was_never_sent(error)
        if may_have_reached(error) or out_of_time:
            known.lost = keyed
        raise
    known.answered = keyed
    return answer


@dataclass(frozen=True, slots=True)
class Made:
    """One sandbox the API answered with."""

    id: str
    created_at: datetime
    #: It had not started when the API answered, so it can hold no work.
    never_ran: bool
    delete: AsyncTimed[None]


class Cancel(Generic[A]):
    """Deletes what a ``create`` or ``fork`` made, once its caller has given the call up."""

    def __init__(
        self, core: AsyncCore, keyed: Keyed, made_by: Callable[[A], Sequence[Made]]
    ) -> None:
        self._core = core
        self._keyed = keyed
        self._made_by = made_by
        self._spell = core.spell
        self._made: Sequence[Made] = ()
        self._started = time.time()
        self._flight: Flight[A] = Flight()
        self._send: AsyncTimed[A] | None = None

    async def request(self, send: AsyncTimed[A], deadline: Deadline) -> A:
        """Makes the request that makes something, so cleaning up can still learn its answer."""
        self._send = send
        return await self._flight.run(partial(send, deadline))

    def answered(self, answer: A) -> None:
        """Takes what the API answered with, before anything reads it again."""
        self._made = self._made_by(answer)

    async def clean_up(self) -> None:
        """Deletes what the call made, within ``CANCEL_LIMIT``.

        It raises nothing, so what stopped the call still stands: what could not be done is a
        ``BeyondCleanupWarning``.
        """
        await unstoppable(partial(self._clean_up, Deadline(CANCEL_LIMIT)))

    async def _recover(self, deadline: Deadline) -> None:
        """The answer never came: ask again, with the same key and bytes, for an ID to delete."""
        if self._send is None:
            return
        outcome = await self._flight.land(deadline.left)
        if isinstance(outcome, tuple):
            self.answered(outcome[0])
            return
        if outcome is not None and not may_have_reached(outcome):
            return  # Refused: nothing was made.
        found = False
        delay = 0.2
        try:
            while not found:
                try:
                    self.answered(await self._send(deadline))
                    found = True
                except BeyondError as error:
                    if not ask_again(error):
                        break
                    try:
                        await sleep(deadline.pause(delay))
                    except TimeoutError:
                        break
                    delay = min(delay * 2, 2.0)
        finally:
            if not found:
                warn_unknown(self._spell, self._keyed)

    async def _remove(self, one: Made, deadline: Deadline) -> bool:
        """Deletes one, if this call made it. False: it is not known whether it did."""
        found = verdict(
            self._keyed,
            server_started=self._core.http.server_time(self._started),
            created_at=one.created_at,
            never_ran=one.never_ran,
        )
        if found == "delete":
            await one.delete(deadline)
        return found != "unknown"

    async def _clean_up(self, deadline: Deadline) -> None:
        if not self._made:
            await self._recover(deadline)
        done: set[str] = set()
        either: list[str] = []

        async def remove(one: Made) -> None:
            if await self._remove(one, deadline):
                done.add(one.id)
            else:
                either.append(one.id)

        try:
            await together([partial(remove, one) for one in self._made])
        finally:
            left = [one.id for one in self._made if one.id not in done and one.id not in either]
            if left:
                warn_left(self._spell, self._keyed.call, left)
            if either:
                warn_either(self._spell, self._keyed.call, either)


async def with_deadline(
    what: str,
    known: Known,
    deadline: Deadline,
    work: AsyncCall[T],
    cancel: Cancel[A] | None = None,
) -> T:
    """Runs ``work`` under the deadline.

    Running out raises ``WaitTimeoutError``; the work on the server carries on. ``work`` adds to
    ``known`` whatever it learns of.

    With ``cancel``, for a call that makes something, whatever interrupts it, Ctrl-C included,
    first deletes what it made.

    Returns:
        What ``work`` returns.
    """
    try:
        return await work()
    except ForkFailedError:
        # It already says what is left, and a late deadline must not take that from the caller.
        raise
    except Exception as error:
        # A final answer, such as a failed build, is not hidden by a limit that just ran out.
        answered = isinstance(error, BeyondError) and not unanswered(error)
        if deadline.passed and not answered:
            raise gave_up(what, known, deadline) from error
        if isinstance(error, BeyondError):
            saying_what_is_left(error, known)
        raise
    except GeneratorExit:
        raise
    except BaseException:
        if cancel is not None:
            await cancel.clean_up()
        raise
