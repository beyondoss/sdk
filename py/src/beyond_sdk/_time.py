"""Time limits and moments a caller gives."""

from datetime import UTC, datetime, timedelta
from typing import TypeAlias

from beyond_sdk._guards import bad
from beyond_sdk.errors import ProtocolError

#: Seconds, or a ``timedelta``.
Duration: TypeAlias = float | timedelta
"""A length of time: seconds as a number, or a ``timedelta``."""


def _seconds(name: str, given: object, *, unlimited: bool) -> float:
    if isinstance(given, timedelta):
        seconds = given.total_seconds()
    elif isinstance(given, int | float) and not isinstance(given, bool):
        seconds = given
    else:
        bad(f"{name} must be a number of seconds or a timedelta, not {type(given).__name__}.")
    if not seconds > 0:
        none = ", or math.inf for no limit" if unlimited else ""
        bad(f"{name} must be above 0 seconds{none}, not {seconds}.")
    try:
        return float(seconds)
    except OverflowError:
        bad(f"{name} is too large.")


def duration(name: str, value: Duration, *, unlimited: bool = True) -> float:
    """A time in seconds: more than zero. ``math.inf`` is no limit, where ``unlimited``."""
    return _seconds(name, value, unlimited=unlimited)


def _aware(name: str, given: object) -> datetime:
    if not isinstance(given, datetime) or given.utcoffset() is None:
        bad(f"{name} must be a datetime with a time zone.")
    return given


def rfc3339(name: str, value: datetime) -> str:
    """A moment as the API takes it: UTC, to the millisecond, ending in `Z`."""
    moment = _aware(name, value)
    try:
        utc = moment.astimezone(UTC)
    except OverflowError:
        bad(f"{name} is outside the years 1 to 9999 in UTC.")
    return utc.replace(tzinfo=None).isoformat(timespec="milliseconds") + "Z"


def moment(text: str) -> datetime:
    """A time the API sent."""
    try:
        found = datetime.fromisoformat(text)
    except ValueError:
        found = None
    if found is None or found.utcoffset() is None:
        msg = "The API's answer is not as expected: a time should be RFC 3339."
        raise ProtocolError(msg)
    return found


def optional_moment(text: str | None) -> datetime | None:
    return None if text is None else moment(text)


def span(seconds: int) -> timedelta:
    """A length of time the API sent."""
    try:
        return timedelta(seconds=seconds)
    except OverflowError:
        msg = "The API's answer is not as expected: a length of time is too large."
        raise ProtocolError(msg) from None
