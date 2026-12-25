"""Time limits and moments a caller gives."""

import math
from datetime import UTC, datetime, timedelta
from typing import TypeAlias

from beyond_sdk._checks import reject
from beyond_sdk.errors import ProtocolError

#: Seconds, or a ``timedelta``.
Duration: TypeAlias = float | timedelta
"""A length of time: seconds as a number, or a ``timedelta``."""


def _seconds(name: str, value: object, *, unlimited: bool) -> float:
    if isinstance(value, timedelta):
        seconds = value.total_seconds()
    elif isinstance(value, int | float) and not isinstance(value, bool):
        seconds = value
    else:
        reject(f"{name} must be a number of seconds or a timedelta, not {type(value).__name__}.")
    if not seconds > 0:
        none = ", or math.inf for no limit" if unlimited else ""
        reject(f"{name} must be above 0 seconds{none}, not {seconds}.")
    try:
        return float(seconds)
    except OverflowError:
        reject(f"{name} is too large.")


def duration(name: str, value: Duration, *, unlimited: bool = True) -> float:
    """A time in seconds: more than zero. ``math.inf`` is no limit, where ``unlimited``."""
    return _seconds(name, value, unlimited=unlimited)


def _aware(name: str, value: object) -> datetime:
    if not isinstance(value, datetime) or value.utcoffset() is None:
        reject(f"{name} must be a datetime with a time zone.")
    return value


def rfc3339(name: str, value: datetime) -> str:
    """A moment as the API takes it: UTC, to the millisecond, ending in `Z`."""
    moment = _aware(name, value)
    try:
        utc = moment.astimezone(UTC)
    except OverflowError:
        reject(f"{name} is outside the years 1 to 9999 in UTC.")
    return utc.replace(tzinfo=None).isoformat(timespec="milliseconds") + "Z"


def moment(text: str) -> datetime:
    """A time the API sent."""
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        parsed = None
    if parsed is None or parsed.utcoffset() is None:
        msg = "The API's answer is not as expected: a time should be RFC 3339."
        raise ProtocolError(msg)
    return parsed


def optional_moment(text: str | None) -> datetime | None:
    return None if text is None else moment(text)


def span(seconds: int) -> timedelta:
    """A length of time the API sent."""
    try:
        return timedelta(seconds=seconds)
    except OverflowError:
        msg = "The API's answer is not as expected: a length of time is too large."
        raise ProtocolError(msg) from None


def whole_seconds(name: str, value: Duration) -> int:
    seconds = duration(name, value, unlimited=False)
    if not math.isfinite(seconds) or not seconds.is_integer():
        reject(f"{name} must be a whole number of seconds, not {seconds}.")
    return int(seconds)
