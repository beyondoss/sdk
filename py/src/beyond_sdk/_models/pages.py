"""One page of a list."""

# No ``from __future__ import annotations``: a page of one kind inherits these fields, and as text
# their ``T`` would be looked up in its module.
from dataclasses import dataclass
from typing import Generic, Literal, Protocol, TypeAlias, TypeVar

T = TypeVar("T")


@dataclass(frozen=True, slots=True)
class Page(Generic[T]):
    """One page of a list.

    Attributes:
        items: What the page holds.
        next: Pass it as ``after`` to read the next page. ``None`` on the last one.
    """

    items: tuple[T, ...]
    next: str | None = None


class _Listed(Protocol):
    """A list the API answered with."""

    @property
    def has_more(self) -> bool: ...

    @property
    def next_page(self) -> str | None: ...


def following(found: _Listed) -> str | None:
    """What to pass as ``after`` for the page after this one, or ``None`` on the last."""
    return found.next_page if found.has_more else None


Order: TypeAlias = Literal["newest", "oldest"]
"""Which end of a list comes first."""
