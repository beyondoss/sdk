"""Which client a class method uses: the one it is bound to, or else the default one, made on first
use from the environment.
"""

from __future__ import annotations

from typing import ClassVar, TypeVar

from .. import _fork
from .core import AsyncCore, new_core

_lock = _fork.Lock()
_made: list[AsyncCore] = []


def default_core() -> AsyncCore:
    with _lock:
        if not _made:
            _made.append(new_core())
        return _made[0]


class AsyncBound:
    """A class whose class methods reach the API through one client."""

    #: The client of ``beyond.sandboxes`` and the like. None: the default one.
    _bound: ClassVar[AsyncCore | None] = None

    @classmethod
    def _client(cls) -> AsyncCore:
        return cls._bound or default_core()


B = TypeVar("B", bound=AsyncBound)


def bound(kind: type[B], core: AsyncCore) -> type[B]:
    """``kind`` whose class methods use ``core``."""
    made = type(kind.__name__, (kind,), {"_bound": core})
    assert issubclass(made, kind)  # noqa: S101
    return made
