"""A message to Beyond's staff. No I/O."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class SupportRequest:
    """A support request the API has taken.

    Attributes:
        email: Where the answer goes.
        message: What happens next.
    """

    email: str
    message: str
