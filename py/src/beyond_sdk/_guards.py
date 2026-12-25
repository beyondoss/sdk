"""Narrowing what came from the caller or the API, and refusing it. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Never, TypeAlias, TypeGuard

from beyond_sdk.errors import BadInputError

#: Several strings. Not one ``str``, which would pass for a sequence of its letters.
Strings: TypeAlias = list[str] | tuple[str, ...]
"""A list or tuple of strings. One ``str`` is refused, since it would read as its letters."""


def is_list(value: object) -> TypeGuard[list[object] | tuple[object, ...]]:
    return isinstance(value, list | tuple)


def is_mapping(value: object) -> TypeGuard[Mapping[object, object]]:
    return isinstance(value, Mapping)


def bad(message: str) -> Never:
    raise BadInputError(message)


def sentence(text: str) -> str:
    """``text`` as a whole sentence, to go before another one."""
    return text if text.endswith((".", "!", "?")) else f"{text}."


def forget_frames(error: BaseException) -> None:
    """Drops the frames of an error and of those behind it: their locals hold keys and values."""
    seen: set[int] = set()
    links: list[BaseException | None] = [error]
    while links:
        link = links.pop()
        if link is not None and id(link) not in seen:
            seen.add(id(link))
            link.__traceback__ = None
            links += (link.__cause__, link.__context__)


def refuse_unknown(call: str, unknown: dict[str, object]) -> None:
    """The arguments a catch-all took. It names them and never their values."""
    if unknown:
        names = ", ".join(unknown)
        # What a misspelt ``env_vars`` held must not be in a traceback's locals.
        unknown.clear()
        msg = f"{call}() got an unexpected keyword argument: {names}"
        raise TypeError(msg)
