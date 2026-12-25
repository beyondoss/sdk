"""Narrowing what came from the caller or the API, and refusing it. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Never, TypeAlias, TypeGuard

from .errors import BadInputError

#: Several strings. Not one ``str``, which would pass for a sequence of its letters.
Strings: TypeAlias = list[str] | tuple[str, ...]


def is_list(value: object) -> TypeGuard[list[object] | tuple[object, ...]]:
    return isinstance(value, list | tuple)


def is_mapping(value: object) -> TypeGuard[Mapping[object, object]]:
    return isinstance(value, Mapping)


def bad(message: str) -> Never:
    raise BadInputError(message)


def refuse_unknown(call: str, unknown: dict[str, object]) -> None:
    """The arguments a catch-all took. It names them and never their values."""
    if unknown:
        names = ", ".join(unknown)
        # What a misspelt ``env_vars`` held must not be in a traceback's locals.
        unknown.clear()
        raise TypeError(f"{call}() got an unexpected keyword argument: {names}")
