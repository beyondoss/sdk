"""What stands between a command and its sandbox decides: values and pure functions. No I/O.

Both clients' fronts (``_async/front.py``) are these decisions plus their I/O.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
from typing import Final, Literal, TypeAlias

from beyond_sdk._checks import as_sentence
from beyond_sdk._models.sandbox import FailedState, SandboxState
from beyond_sdk._models.secret import Secret
from beyond_sdk.errors import BeyondError, NotFoundError, PausedError, StartFailedError

#: How long a 503, which ran nothing, is asked again.
RETRY_FOR: Final = 30.0
#: While it keeps answering 503, how often to ask the API why.
ASK_EVERY: Final = 5.0
_FIRST_PAUSE: Final = 0.1
#: The first command waits for this, so it bounds what waiting adds to it.
_LONGEST_PAUSE: Final = 0.25
#: What is asked of the API for a command token.
TOKEN_LIFETIME: Final = timedelta(minutes=10)
#: A token this close to its end is not sent.
_UNUSABLE_BEFORE: Final = 30.0
#: A token in use is renewed this long before its end, behind the caller's back.
_RENEW_BEFORE: Final = 120.0
#: How long a renewal nobody waits for is tried.
AHEAD_LIMIT: Final = 5.0
#: The answers a front is asked about.
REFUSALS: Final = frozenset({401, 403, 404, 409, 503})


@dataclass(frozen=True, slots=True, kw_only=True)
class Grant:
    """A command token and the address it may be sent to."""

    url: str
    token: Secret
    #: When it ends, on the API's clock, in seconds since 1970.
    expires_at: float
    #: When it was got, in ``time.monotonic()``.
    got_at: float = field(compare=False)


def usable(grant: Grant | None, now: float) -> bool:
    """Whether ``grant`` can still be sent at ``now``, on the API's clock."""
    return grant is not None and grant.expires_at - now >= _UNUSABLE_BEFORE


def due(grant: Grant, now: float) -> float:
    """Seconds from ``now``, on the API's clock, until ``grant`` should be renewed."""
    return grant.expires_at - now - _RENEW_BEFORE


Step: TypeAlias = Literal["new_token", "read_again", "wait", "conflict", "give_up"]
"""What to do about a refused request."""


def next_step(status: int, code: str, *, attempt: int, elapsed: float, new_token: bool) -> Step:
    """What a refusal asks for. A request is only sent again when the refusal proves nothing ran.

    Args:
        status: The HTTP status.
        code: The error code of the answer.
        attempt: How often the request has been sent.
        elapsed: Seconds since it was first about to be sent.
        new_token: The token that was refused was got for this request, after it began.

    Returns:
        The step to take.
    """
    if status == 401:
        # One new token for a request: a second refusal of a new one is the answer.
        return "new_token" if attempt == 1 or not new_token else "give_up"
    if status == 403:
        return "read_again"
    # The edge's page, which has no code: it does not know the address, so nothing ran.
    if status == 503 or (status == 404 and code in {"", "endpoint"}):
        return "wait" if elapsed < RETRY_FOR else "give_up"
    # A paused sandbox answers 409 ``conflict``; so does a job that has ended.
    return "conflict" if status == 409 and code == "conflict" else "give_up"


def pause_before(attempt: int) -> float:
    """How long to wait before the request after ``attempt``."""
    return min(_FIRST_PAUSE * 2 ** min(attempt - 1, 8), _LONGEST_PAUSE)


def deleted(sandbox_id: str) -> NotFoundError:
    error = NotFoundError(f"Sandbox {sandbox_id} is deleted.")
    error.hint = "Create another sandbox: this one stays gone."
    return error


def resuming(state: SandboxState) -> bool:
    """Whether the sandbox is still paused, and on its way back."""
    return state.status == "paused" and state.pending_action == "resume"


def why_blocked(sandbox_id: str, state: SandboxState) -> BeyondError | None:
    """Why the sandbox cannot answer, when waiting will not help."""
    if state.status == "paused" and not resuming(state):
        return PausedError(f"Sandbox {sandbox_id} is paused.")
    # Only a delete drains a sandbox: it is on its way out.
    if state.status in ("draining", "deleting", "deleted"):
        return deleted(sandbox_id)
    if isinstance(state, FailedState):
        msg = f"Sandbox {sandbox_id} failed: {as_sentence(state.error_message)}"
        return StartFailedError(msg, sandbox_id=sandbox_id)
    return None
