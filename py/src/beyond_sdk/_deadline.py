"""Waiting on the API: the time limit, and what a call that gives up says it left. No I/O."""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Final, Literal

from beyond_sdk._call_names import CallNames
from beyond_sdk._checks import as_sentence
from beyond_sdk._models.times import Duration, duration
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

    def clamp(self, seconds: float) -> float:
        """How long to pause for a pause of ``seconds``, or ``TimeoutError`` once it has passed."""
        if self.passed:
            raise TimeoutError
        return min(seconds, self.left)


#: For a call that waits without a limit of its own.
NO_DEADLINE: Final = Deadline(math.inf)


@dataclass(frozen=True, slots=True, kw_only=True)
class RepeatableRequest:
    """How to repeat a request that makes something."""

    #: The method to call again, such as ``create``.
    call: str
    idempotency_key: str
    sandbox_name: str | None = None
    #: The caller chose the key, so their same call repeats the request.
    caller_chose_key: bool


@dataclass(slots=True)
class Progress:
    """What is known to exist, so that giving up does not lose it."""

    #: How the client's calls are written.
    call_name: CallNames
    sandbox_ids: tuple[str, ...] = ()
    snapshot_id: str | None = None
    build_id: str | None = None
    #: The call made it, so the caller may have no other way to learn of it.
    created: bool = False
    connection_id: str | None = None
    #: A request that may have made something, and whose answer never came.
    lost: RepeatableRequest | None = None
    #: A request with an idempotency key that was answered.
    answered: RepeatableRequest | None = None
    #: A change to what already exists, as far as it got.
    change: Literal["waiting_to_send", "accepted"] | None = None


def got_no_answer(error: BaseException) -> bool:
    """Whether the API gave no answer about what was asked."""
    if not isinstance(error, BeyondError):
        return False
    if isinstance(error, TransportError | RequestTimeoutError | ProtocolError):
        return True
    status = error.status
    return status is not None and (status == 429 or status >= 500)


def _repeat_advice(lost: RepeatableRequest | None) -> str:
    if lost is None:
        return ""
    named = "" if lost.sandbox_name is None else f" (sandbox {lost.sandbox_name})"
    return (
        f" It may have been made all the same{named}: call {lost.call}() again on this client,"
        f' with the same options and idempotency_key "{lost.idempotency_key}", to get that one'
        " and not a second."
    )


def _left_advice(progress: Progress) -> str:
    ids, call_name = progress.sandbox_ids, progress.call_name
    if progress.change == "accepted":
        connect = call_name("Sandbox.connect")
        return f' The change was accepted and carries on: see it in {connect}("{ids[0]}").state.'
    if progress.change == "waiting_to_send":
        return (
            " This call's restart was not sent, as an earlier one was still going on: call"
            " sandbox.restart() again."
        )
    if progress.build_id is not None:
        return (
            f" Build {progress.build_id} still exists and the work carries on: reach it with "
            f'{call_name("Build.get")}("{progress.build_id}").'
        )
    if progress.snapshot_id is not None and len(ids) <= 1:
        return (
            f" Snapshot {progress.snapshot_id} still exists and the work carries on: reach it with "
            f'{call_name("Snapshot.get")}("{progress.snapshot_id}"), or delete it with '
            f'{call_name("Snapshot.delete_by_id")}("{progress.snapshot_id}").'
        )
    if not ids:
        return ""
    connect, delete = call_name("Sandbox.connect"), call_name("Sandbox.delete_by_id")
    calls = ", ".join(f'{connect}("{one}")' for one in ids)
    return (
        f" It still exists and the work carries on: reach it with {calls}, and delete what you no"
        f" longer need with {delete}(id)."
    )


def _name_what_exists(error: BeyondError, progress: Progress) -> None:
    error.sandbox_ids = progress.sandbox_ids
    error.snapshot_id = progress.snapshot_id
    error.build_id = progress.build_id


def _append_to_message(error: BeyondError, more: str) -> None:
    if more:
        error.args = (f"{as_sentence(str(error))}{more}",)


def _mark_repeatable(error: BeyondError, lost: RepeatableRequest) -> None:
    error.idempotency_key = lost.idempotency_key
    error.sandbox_name = lost.sandbox_name
    error.retryable = lost.caller_chose_key


def add_what_is_left(error: BeyondError, progress: Progress) -> None:
    """Adds to a failure what the call may have made, or has."""
    # An answer that cannot be read does not take the key away from the caller.
    if progress.answered is not None and isinstance(error, ProtocolError):
        error.idempotency_key = progress.answered.idempotency_key
    if progress.lost is not None:
        _append_to_message(error, _repeat_advice(progress.lost))
        _mark_repeatable(error, progress.lost)
    elif (progress.created or progress.change == "accepted") and got_no_answer(error):
        _append_to_message(error, _left_advice(progress))
        _name_what_exists(error, progress)


def wait_timeout_error(what: str, progress: Progress, deadline: Deadline) -> WaitTimeoutError:
    connection = (
        f" Still waiting for connection {progress.connection_id}." if progress.connection_id else ""
    )
    error = WaitTimeoutError(
        f"Gave up waiting for the {what}.{connection}{_left_advice(progress)}"
        f"{_repeat_advice(progress.lost)}",
        connection_id=progress.connection_id,
        waited=time.monotonic() - deadline.started,
    )
    _name_what_exists(error, progress)
    if progress.lost is not None:
        _mark_repeatable(error, progress.lost)
    return error
