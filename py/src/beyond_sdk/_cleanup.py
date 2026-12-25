"""What a cancel does to a call that makes something. No I/O.

Which to delete, and how to say what could not be.
"""

from __future__ import annotations

import logging
import math
import warnings
from collections.abc import Sequence
from datetime import datetime
from typing import Final, Literal

from beyond_sdk._call_names import CallNames
from beyond_sdk._deadline import RepeatableRequest
from beyond_sdk._http.retry import may_have_reached
from beyond_sdk.errors import BeyondError, ConflictError, ProtocolError

#: How long a cancel may spend deleting, from the moment of the cancel.
CANCEL_LIMIT: Final = 10.0


class BeyondCleanupWarning(RuntimeWarning):
    """Sandboxes may be left running, and billed, after an interrupted call.

    It is a warning, not an error, so that the interrupt or error that came first reaches you. An
    interrupted ``create`` or ``fork``, or the end of a ``with`` block, raises it when it could not
    delete what it should, or cannot tell whether anything was made.

    Args:
        message: What happened and what to do.
        sandbox_ids: Sandboxes that may be running.
        idempotency_key: The key to repeat the call with, to find what it made.
        sandbox_name: The name the sandbox was asked for under.

    Attributes:
        sandbox_ids: Sandboxes to delete with ``Sandbox.delete_by_id``. Empty if none is known.
        idempotency_key: When it is not known whether anything was made: call again with it.
        sandbox_name: The name such a call asked for, or ``None``.
    """

    def __init__(
        self,
        message: str,
        *,
        sandbox_ids: tuple[str, ...] = (),
        idempotency_key: str | None = None,
        sandbox_name: str | None = None,
    ) -> None:
        super().__init__(message)
        self.sandbox_ids: tuple[str, ...] = sandbox_ids
        self.idempotency_key: str | None = idempotency_key
        self.sandbox_name: str | None = sandbox_name


def worth_asking_again(error: BeyondError) -> bool:
    """Whether asking again may still get the answer."""
    return may_have_reached(error) or isinstance(error, ConflictError) or error.retryable


def cleanup_decision(
    repeatable: RepeatableRequest,
    *,
    server_started: float | None,
    created_at: datetime,
    never_ran: bool,
) -> Literal["delete", "keep", "unknown"]:
    """Whether to delete a sandbox the API answered with.

    The caller's own key also answers with what an earlier call made, which may hold their work.
    One made before this call, by the API's clock, is left without a word. That clock is read to
    the second, so one of this call's second may be either's: it is deleted only if it had never
    run.

    Returns:
        ``delete``, ``keep``, or ``unknown`` when the answer does not say.
    """
    if not repeatable.caller_chose_key:
        return "delete"
    if server_started is None:
        msg = "The API's answer has no Date, so it is not known whether this call made the sandbox."
        raise ProtocolError(msg)
    if created_at.timestamp() < math.floor(server_started):
        return "keep"
    return "delete" if never_ran else "unknown"


def _warn(warning: BeyondCleanupWarning) -> None:
    try:
        warnings.warn(warning, stacklevel=2)
    except BeyondCleanupWarning:
        # Warnings are turned into errors: it must not take the cancel's place.
        logging.getLogger("beyond_sdk").warning("%s", warning)


def warn_left_running(call_name: CallNames, call: str, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"{call}() was interrupted, and these could not be deleted: {', '.join(ids)}."
            f" Delete each with {call_name('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_not_deleted(call_name: CallNames, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"Leaving the block could not delete these sandboxes: {', '.join(ids)}."
            f" Delete each with {call_name('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_maybe_ours(call_name: CallNames, call: str, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"{call}() was interrupted, and these were left, as it is not known whether this call "
            f"or an earlier one with the same idempotency_key made them: {', '.join(ids)}. Look at"
            f" each with {call_name('Sandbox.connect')}(id), and delete what you don't need with"
            f" {call_name('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_maybe_made(call_name: CallNames, repeatable: RepeatableRequest) -> None:
    named = "" if repeatable.sandbox_name is None else f" (sandbox {repeatable.sandbox_name})"
    _warn(
        BeyondCleanupWarning(
            f"{repeatable.call}() was interrupted, and it is not known whether anything was"
            f" made{named}. To find it, call {repeatable.call}() again on this client with the"
            f' same options and idempotency_key "{repeatable.idempotency_key}", then delete what'
            " it returns with"
            f" {call_name('Sandbox.delete_by_id')}(id).",
            idempotency_key=repeatable.idempotency_key,
            sandbox_name=repeatable.sandbox_name,
        )
    )
