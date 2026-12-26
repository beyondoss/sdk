"""Which failed requests are sent again, and how long after. No I/O."""

from __future__ import annotations

import math
import random
import re
from email.utils import parsedate_to_datetime
from weakref import WeakSet

from beyond_sdk.errors import BeyondError

#: How long the API holds a ``wait=`` request.
HOLD = 25.0
#: Backoff stops growing here, however many retries are allowed.
_LONGEST_BACKOFF = 30.0
#: A longer ``Retry-After`` is the caller's to wait out.
_LONGEST_RETRY_WAIT = 60.0

#: The API refused these before doing anything, so any request can be resent.
_REFUSALS = frozenset({"rate", "create_rate", "overloaded", "node_unavailable"})

_REPEATABLE_WITH_KEY = re.compile(
    r"/v1/(sandboxes|snapshots|builds|sandboxes/[^/]+/(fork|restart))"
)
# Linking what is already linked changes nothing, a volume's name gives back the volume that
# has it, and one support request a day is sent once.
_REPEATABLE_WITHOUT_KEY = re.compile(
    r"/v1/volumes"
    r"|/v1/support-requests"
    r"|.*/(exec-token|preview-token|ssh-cert)"
    r"|/v1/connections/[^/]+/sandboxes/[^/]+"
)

_reached: WeakSet[BeyondError] = WeakSet()
#: No connection was made for these, so nothing was sent.
_unsent: WeakSet[BeyondError] = WeakSet()


def never_sent(error: BeyondError) -> None:
    _unsent.add(error)


def was_never_sent(error: BeyondError) -> bool:
    return error in _unsent


def may_have_reached(error: BaseException) -> bool:
    """Whether a write that failed this way may have been carried out."""
    return isinstance(error, BeyondError) and error in _reached


def safe_to_repeat(method: str, path: str, *, has_key: bool) -> bool:
    """Whether sending the request twice does no more than sending it once."""
    if method != "POST":
        return method != "PATCH"
    return (_REPEATABLE_WITH_KEY if has_key else _REPEATABLE_WITHOUT_KEY).fullmatch(
        path
    ) is not None


def _refused_before(method: str, error: BeyondError) -> bool:
    # A ``PATCH`` gets ``node_unavailable`` after a new size was saved.
    return (
        error.status is not None
        and error.code in _REFUSALS
        and not (method == "PATCH" and error.code == "node_unavailable")
    )


def retry_after(value: str | None, now: float) -> float | None:
    """The header's seconds, from a number or an HTTP date."""
    if value is None:
        return None
    try:
        seconds = float(value)
    except ValueError:
        try:
            seconds = parsedate_to_datetime(value).timestamp() - now
        except (ValueError, OverflowError):
            return None
    return max(0.0, seconds) if math.isfinite(seconds) else None


class Attempts:
    """The retry rule over the attempts of one request."""

    def __init__(self, *, method: str, path: str, has_key: bool, once: bool, retries: int) -> None:
        self._method = method
        #: A write guarded by a generation would be refused although the first try worked,
        #: so a lost answer is reported, not retried.
        self._safe = not once and safe_to_repeat(method, path, has_key=has_key)
        self._has_key = has_key
        self._retries = retries
        self._made = 0
        #: An earlier attempt may have reached the API.
        self.unanswered = False

    def deleted_before(self, error: BeyondError) -> bool:
        """An earlier attempt deleted it, and its answer was lost."""
        return self._method == "DELETE" and self.unanswered and error.status == 404

    def give_up(self, error: BeyondError) -> None:
        """``error`` is the last word: remembers whether the write may have been carried out."""
        status = error.status
        # A 4xx says nothing was done, unless an earlier attempt got no answer.
        answered_no = was_never_sent(error) or (
            status is not None
            and status >= 400
            and (status < 500 or status == 501 or _refused_before(self._method, error))
        )
        if self._method != "GET" and (self.unanswered or not answered_no):
            _reached.add(error)

    def wait_before_retry(self, error: BeyondError, after: float | None) -> float | None:
        """Seconds to wait before the next attempt, or ``None`` to raise ``error``."""
        status = error.status
        refused = _refused_before(self._method, error)
        lost = status is None or status == 429 or (status >= 500 and status != 501)
        # A has_key request whose first attempt is still being carried out.
        pending = self.unanswered and self._has_key and error.code == "conflict"
        retry = (
            self._made < self._retries
            and (refused or (self._safe and (lost or pending)))
            and (after or 0.0) <= _LONGEST_RETRY_WAIT
        )
        if not retry:
            self.give_up(error)
            return None
        self.unanswered = self.unanswered or not (refused or was_never_sent(error))
        self._made += 1
        if after is not None:
            return after
        backoff = min(0.25 * 2.0 ** min(self._made - 1, 16), _LONGEST_BACKOFF)
        return backoff * (1 + random.random())  # noqa: S311
