"""Waiting on the API: the time limit, and what a call that gives up says it left. No I/O."""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Final, Literal

from beyond_sdk._guards import sentence
from beyond_sdk._spell import Spell
from beyond_sdk._time import Duration, duration
from beyond_sdk.errors import (
    BeyondError,
    ProtocolError,
    RequestTimeoutError,
    TransportError,
    WaitTimeoutError,
)

#: So that a change which never settles fails instead of hanging.
_DEFAULT_WAIT: Final = 600.0
#: How long a wait goes on while no read is answered: longer than an API restart.
OUTAGE: Final = 60.0


class Deadline:
    """When a call gives up. Every request and pause of it is bounded by what is left."""

    __slots__ = ("_until", "started")

    def __init__(self, seconds: float) -> None:
        self.started: float = time.monotonic()
        self._until = self.started + seconds

    @classmethod
    def for_wait(cls, wait_timeout: Duration | None) -> Deadline:
        """The deadline of a wait, ``wait_timeout`` from now, or the default one."""
        if wait_timeout is None:
            return cls(_DEFAULT_WAIT)
        return cls(duration("wait_timeout", wait_timeout))

    @property
    def left(self) -> float:
        return max(0.0, self._until - time.monotonic())

    @property
    def passed(self) -> bool:
        return time.monotonic() >= self._until

    def pause(self, seconds: float) -> float:
        """How long to pause for a pause of ``seconds``, or ``TimeoutError`` once it has passed."""
        if self.passed:
            raise TimeoutError
        return min(seconds, self.left)


#: For a call that waits without a limit of its own.
FOREVER: Final = Deadline(math.inf)


@dataclass(frozen=True, slots=True, kw_only=True)
class Keyed:
    """How to repeat a request that makes something."""

    #: The method to call again, such as ``create``.
    call: str
    idempotency_key: str
    sandbox_name: str | None = None
    #: The caller chose the key, so their same call repeats the request.
    given: bool


@dataclass(slots=True)
class Known:
    """What is known to exist, so that giving up does not lose it."""

    #: How the client's calls are written.
    spell: Spell
    sandbox_ids: tuple[str, ...] = ()
    snapshot_id: str | None = None
    build_id: str | None = None
    #: The call made it, so the caller may have no other way to learn of it.
    made: bool = False
    #: A request that may have made something, and whose answer never came.
    lost: Keyed | None = None
    #: A request with an idempotency key that was answered.
    answered: Keyed | None = None
    #: A change to what already exists, as far as it got.
    change: Literal["waiting_to_send", "accepted"] | None = None


def unanswered(error: BaseException) -> bool:
    """Whether the API gave no answer about what was asked."""
    if not isinstance(error, BeyondError):
        return False
    if isinstance(error, TransportError | RequestTimeoutError | ProtocolError):
        return True
    status = error.status
    return status is not None and (status == 429 or status >= 500)


def _repeat(lost: Keyed | None) -> str:
    if lost is None:
        return ""
    named = "" if lost.sandbox_name is None else f" (sandbox {lost.sandbox_name})"
    return (
        f" It may have been made all the same{named}: call {lost.call}() again on this client,"
        f' with the same options and idempotency_key "{lost.idempotency_key}", to get that one'
        " and not a second."
    )


def _left(known: Known) -> str:
    ids, spell = known.sandbox_ids, known.spell
    if known.change == "accepted":
        connect = spell("Sandbox.connect")
        return f' The change was accepted and carries on: see it in {connect}("{ids[0]}").state.'
    if known.change == "waiting_to_send":
        return (
            " This call's restart was not sent, as an earlier one was still going on: call"
            " sandbox.restart() again."
        )
    if known.build_id is not None:
        return (
            f" Build {known.build_id} still exists and the work carries on: reach it with "
            f'{spell("Build.get")}("{known.build_id}").'
        )
    if known.snapshot_id is not None and len(ids) <= 1:
        return (
            f" Snapshot {known.snapshot_id} still exists and the work carries on: reach it with "
            f'{spell("Snapshot.get")}("{known.snapshot_id}"), or delete it with '
            f'{spell("Snapshot.delete_by_id")}("{known.snapshot_id}").'
        )
    if not ids:
        return ""
    connect, delete = spell("Sandbox.connect"), spell("Sandbox.delete_by_id")
    calls = ", ".join(f'{connect}("{one}")' for one in ids)
    return (
        f" It still exists and the work carries on: reach it with {calls}, and delete what you no"
        f" longer need with {delete}(id)."
    )


def _name(error: BeyondError, known: Known) -> None:
    error.sandbox_ids = known.sandbox_ids
    error.snapshot_id = known.snapshot_id
    error.build_id = known.build_id


def _say(error: BeyondError, more: str) -> None:
    if more:
        error.args = (f"{sentence(str(error))}{more}",)


def _repeating(error: BeyondError, lost: Keyed) -> None:
    error.idempotency_key = lost.idempotency_key
    error.sandbox_name = lost.sandbox_name
    error.retryable = lost.given


def saying_what_is_left(error: BeyondError, known: Known) -> None:
    """Adds to a failure what the call may have made, or has."""
    # An answer that cannot be read does not take the key away from the caller.
    if known.answered is not None and isinstance(error, ProtocolError):
        error.idempotency_key = known.answered.idempotency_key
    if known.lost is not None:
        _say(error, _repeat(known.lost))
        _repeating(error, known.lost)
    elif (known.made or known.change == "accepted") and unanswered(error):
        _say(error, _left(known))
        _name(error, known)


def gave_up(what: str, known: Known, deadline: Deadline) -> WaitTimeoutError:
    error = WaitTimeoutError(
        f"Gave up waiting for the {what}.{_left(known)}{_repeat(known.lost)}",
        waited=time.monotonic() - deadline.started,
    )
    _name(error, known)
    if known.lost is not None:
        _repeating(error, known.lost)
    return error
