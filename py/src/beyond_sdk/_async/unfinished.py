"""A call that did not finish: what it may have left, and deleting what it made."""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from functools import partial
from typing import Generic, TypeVar

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.polling import AsyncCall, AsyncDeadlineCall, T
from beyond_sdk._cleanup import (
    CANCEL_LIMIT,
    cleanup_decision,
    warn_left_running,
    warn_maybe_made,
    warn_maybe_ours,
    worth_asking_again,
)
from beyond_sdk._deadline import (
    Deadline,
    Progress,
    RepeatableRequest,
    add_what_is_left,
    got_no_answer,
    wait_timeout_error,
)
from beyond_sdk._http.retry import may_have_reached, was_never_sent
from beyond_sdk._io_async import ShieldedRequest, gather_results, run_shielded, sleep
from beyond_sdk.errors import BeyondError, ForkFailedError

A = TypeVar("A")


async def send_repeatable(
    progress: Progress,
    repeatable: RepeatableRequest,
    deadline: Deadline,
    send: AsyncCall[T],
) -> T:
    """Sends a request that carries an idempotency key.

    When it fails without saying that nothing was done, ``progress`` keeps how to repeat it.

    Returns:
        What the request returns.
    """
    try:
        answer = await send()
    except BeyondError as error:
        out_of_time = deadline.passed and got_no_answer(error) and not was_never_sent(error)
        if may_have_reached(error) or out_of_time:
            progress.lost = repeatable
        raise
    progress.answered = repeatable
    return answer


@dataclass(frozen=True, slots=True)
class CreatedSandbox:
    """One sandbox the API answered with."""

    id: str
    created_at: datetime
    #: It had not started when the API answered, so it can hold no work.
    never_ran: bool
    delete: AsyncDeadlineCall[None]


class CancelCleanup(Generic[A]):
    """Deletes what a ``create`` or ``fork`` made, once its caller has given the call up."""

    def __init__(
        self,
        core: AsyncCore,
        repeatable: RepeatableRequest,
        created_by: Callable[[A], Sequence[CreatedSandbox]],
    ) -> None:
        self._core = core
        self._repeatable = repeatable
        self._created_by = created_by
        self._call_name = core.call_name
        self._created: Sequence[CreatedSandbox] = ()
        self._began = time.time()
        self._shielded: ShieldedRequest[A] = ShieldedRequest()
        self._resend: AsyncDeadlineCall[A] | None = None

    async def send(self, send: AsyncDeadlineCall[A], deadline: Deadline) -> A:
        """Makes the request that makes something, so cleaning up can still learn its answer."""
        self._resend = send
        return await self._shielded.run(partial(send, deadline))

    def record(self, answer: A) -> None:
        """Takes what the API answered with, before anything reads it again."""
        self._created = self._created_by(answer)

    async def clean_up(self) -> None:
        """Deletes what the call made, within ``CANCEL_LIMIT``.

        It raises nothing, so what stopped the call still stands: what could not be done is a
        ``BeyondCleanupWarning``.
        """
        await run_shielded(partial(self._clean_up, Deadline(CANCEL_LIMIT)))

    async def _recover(self, deadline: Deadline) -> None:
        """The answer never came: ask again, with the same key and bytes, for an ID to delete."""
        if self._resend is None:
            return
        outcome = await self._shielded.outcome_after_cancel(deadline.left)
        if isinstance(outcome, tuple):
            self.record(outcome[0])
            return
        if outcome is not None and not may_have_reached(outcome):
            return  # Refused: nothing was made.
        recovered = False
        delay = 0.2
        try:
            while not recovered:
                try:
                    self.record(await self._resend(deadline))
                    recovered = True
                except BeyondError as error:
                    if not worth_asking_again(error):
                        break
                    try:
                        await sleep(deadline.clamp(delay))
                    except TimeoutError:
                        break
                    delay = min(delay * 2, 2.0)
        finally:
            if not recovered:
                warn_maybe_made(self._call_name, self._repeatable)

    async def _remove(self, sandbox: CreatedSandbox, deadline: Deadline) -> bool:
        """Deletes one, if this call made it. False: it is not known whether it did."""
        decision = cleanup_decision(
            self._repeatable,
            server_started=self._core.http.server_time(self._began),
            created_at=sandbox.created_at,
            never_ran=sandbox.never_ran,
        )
        if decision == "delete":
            await sandbox.delete(deadline)
        return decision != "unknown"

    async def discard_new(self, progress: Progress) -> None:
        """A caller's key could have returned a sandbox from a previous call."""
        if not self._repeatable.caller_chose_key:
            await self._clean_up(Deadline(CANCEL_LIMIT), progress)

    async def _clean_up(self, deadline: Deadline, progress: Progress | None = None) -> None:
        if not self._created:
            await self._recover(deadline)
        done: set[str] = set()
        either: list[str] = []

        async def remove(sandbox: CreatedSandbox) -> None:
            if await self._remove(sandbox, deadline):
                done.add(sandbox.id)
            else:
                either.append(sandbox.id)

        try:
            await gather_results([partial(remove, sandbox) for sandbox in self._created])
        finally:
            left = [
                sandbox.id
                for sandbox in self._created
                if sandbox.id not in done and sandbox.id not in either
            ]
            if progress is not None and done and not left and not either:
                progress.sandbox_ids = ()
                progress.created = False
            if left:
                warn_left_running(self._call_name, self._repeatable.call, left)
            if either:
                warn_maybe_ours(self._call_name, self._repeatable.call, either)


async def run_with_deadline(
    what: str,
    progress: Progress,
    deadline: Deadline,
    work: AsyncCall[T],
    cancel: CancelCleanup[A] | None = None,
) -> T:
    """Runs ``work`` under the deadline.

    Running out raises ``WaitTimeoutError``; the work on the server carries on. ``work`` adds to
    ``progress`` whatever it learns of.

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
        answered = isinstance(error, BeyondError) and not got_no_answer(error)
        if deadline.passed and not answered:
            raise wait_timeout_error(what, progress, deadline) from error
        if isinstance(error, BeyondError):
            add_what_is_left(error, progress)
        raise
    except GeneratorExit:
        raise
    except BaseException:
        if cancel is not None:
            await cancel.clean_up()
        raise
