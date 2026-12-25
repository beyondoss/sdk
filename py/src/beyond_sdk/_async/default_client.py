"""The client a class method uses: the one it is bound to, or else the default one.

The default client is made on first use, from the environment.
"""

from __future__ import annotations

from types import new_class
from typing import ClassVar, TypeVar

from beyond_sdk import _after_fork
from beyond_sdk._async.core import AsyncCore, new_core

_lock = _after_fork.Lock()
_made: list[AsyncCore] = []


def default_core() -> AsyncCore:
    with _lock.held:
        if not _made:
            _made.append(new_core(default=True))
        return _made[0]


class _BindableMeta(type):
    """A metaclass: only one can make ``isinstance(x, beyond.sandboxes)`` ask the unbound class."""

    def __instancecheck__(cls, instance: object) -> bool:
        return type.__instancecheck__(cls.__dict__.get("_unbound", cls), instance)


class AsyncClientBound(metaclass=_BindableMeta):
    """A class whose class methods reach the API through one client."""

    #: The client of ``beyond.sandboxes`` and the like. None: the default one.
    _bound: ClassVar[AsyncCore | None] = None

    @classmethod
    def _client(cls) -> AsyncCore:
        return cls._bound or default_core()


B = TypeVar("B", bound=AsyncClientBound)


def bind(kind: type[B], core: AsyncCore) -> type[B]:
    """``kind`` whose class methods use ``core``."""
    # ``new_class``, not ``type``: the base has a metaclass of its own.
    given = {"_bound": core, "_unbound": kind}
    made = new_class(kind.__name__, (kind,), exec_body=lambda body: body.update(given))
    assert issubclass(made, kind)  # noqa: S101
    return made
