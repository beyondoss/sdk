"""What a cancel does to a call that makes something: which to delete, and how to say what could
not be. No I/O."""

from __future__ import annotations

import logging
import math
import warnings
from collections.abc import Sequence
from datetime import datetime
from typing import Final, Literal

from ._retry import may_have_reached
from ._spell import Spell
from ._waiting import Keyed
from .errors import BeyondError, ConflictError, ProtocolError

#: How long a cancel may spend deleting, from the moment of the cancel.
CANCEL_LIMIT: Final = 10.0


class BeyondCleanupWarning(RuntimeWarning):
    """Sandboxes may be left running: a cancelled ``create`` or ``fork``, or the end of a ``with``
    block, could not delete them, or cannot tell whether anything was made.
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


def ask_again(error: BeyondError) -> bool:
    """Whether asking again may still get the answer."""
    return may_have_reached(error) or isinstance(error, ConflictError) or error.retryable


def verdict(
    keyed: Keyed, *, server_started: float | None, created_at: datetime, never_ran: bool
) -> Literal["delete", "keep", "unknown"]:
    """Whether to delete a sandbox the API answered with.

    The caller's own key also answers with what an earlier call made, which may hold their work.
    One made before this call, by the API's clock, is left without a word. That clock is read to
    the second, so one of this call's second may be either's: it is deleted only if it had never
    run.
    """
    if not keyed.given:
        return "delete"
    if server_started is None:
        raise ProtocolError(
            "The API's answer has no Date, so it is not known whether this call made the sandbox."
        )
    if created_at.timestamp() < math.floor(server_started):
        return "keep"
    return "delete" if never_ran else "unknown"


def _warn(warning: BeyondCleanupWarning) -> None:
    try:
        warnings.warn(warning, stacklevel=2)
    except BeyondCleanupWarning:
        # Warnings are turned into errors: it must not take the cancel's place.
        logging.getLogger("beyond_sdk").warning("%s", warning)


def warn_left(spell: Spell, call: str, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"{call}() was cancelled, and these could not be deleted: {', '.join(ids)}."
            f" Delete each with {spell('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_not_deleted(spell: Spell, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"Leaving the block could not delete these sandboxes: {', '.join(ids)}."
            f" Delete each with {spell('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_either(spell: Spell, call: str, ids: Sequence[str]) -> None:
    _warn(
        BeyondCleanupWarning(
            f"{call}() was cancelled, and these were left, as it is not known whether this call or"
            f" an earlier one with the same idempotency_key made them: {', '.join(ids)}. Look at"
            f" each with {spell('Sandbox.connect')}(id), and delete what you don't need with"
            f" {spell('Sandbox.delete_by_id')}(id).",
            sandbox_ids=tuple(ids),
        )
    )


def warn_unknown(spell: Spell, keyed: Keyed) -> None:
    named = "" if keyed.sandbox_name is None else f" (sandbox {keyed.sandbox_name})"
    _warn(
        BeyondCleanupWarning(
            f"{keyed.call}() was cancelled, and it is not known whether anything was made{named}."
            f" To find it, call {keyed.call}() again on this client with the same options and"
            f' idempotency_key "{keyed.idempotency_key}", then delete what it returns with'
            f" {spell('Sandbox.delete_by_id')}(id).",
            idempotency_key=keyed.idempotency_key,
            sandbox_name=keyed.sandbox_name,
        )
    )
