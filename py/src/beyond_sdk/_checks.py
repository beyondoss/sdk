"""Narrowing what came from the caller or the API, and refusing it. No I/O."""

from __future__ import annotations

from collections.abc import Collection, Mapping
from typing import Never, TypeAlias, TypeGuard

import httpx2

from beyond_sdk.errors import BadInputError

#: Several strings. Not one ``str``, which would pass for a sequence of its letters.
Strings: TypeAlias = list[str] | tuple[str, ...]
"""A list or tuple of strings. One ``str`` is refused, since it would read as its letters."""


def is_list(value: object) -> TypeGuard[list[object] | tuple[object, ...]]:
    return isinstance(value, list | tuple)


def is_mapping(value: object) -> TypeGuard[Mapping[object, object]]:
    return isinstance(value, Mapping)


def reject(message: str) -> Never:
    raise BadInputError(message)


def as_sentence(text: str) -> str:
    """``text`` as a whole sentence, to go before another one."""
    return text if text.endswith((".", "!", "?")) else f"{text}."


def drop_tracebacks(error: BaseException) -> None:
    """Drops what an error and those behind it hold of a request: its headers have the key.

    That is their frames, whose locals hold keys and values, and the request a transport's error
    carries. Its method and address stay.
    """
    seen: set[int] = set()
    links: list[BaseException | None] = [error]
    while links:
        link = links.pop()
        if link is not None and id(link) not in seen:
            seen.add(id(link))
            link.__traceback__ = None
            if isinstance(link, httpx2.RequestError) and link.__dict__.get("_request") is not None:
                link.request = httpx2.Request(link.request.method, link.request.url)
            links += (link.__cause__, link.__context__)


def reject_unknown_arguments(call: str, unknown: dict[str, object]) -> None:
    """The arguments a catch-all took. It names them and never their values."""
    if unknown:
        names = ", ".join(unknown)
        # What a misspelt ``env_vars`` held must not be in a traceback's locals.
        unknown.clear()
        msg = f"{call}() got an unexpected keyword argument: {names}"
        raise TypeError(msg)


def known_fields(what: str, value: object, known: Collection[str]) -> Mapping[object, object]:
    """``value`` as a dict with the known keys only: a misspelt one would do something else."""
    names = ", ".join(known)
    if not is_mapping(value):
        reject(f"{what} takes a dict with any of: {names}.")
    for key in value:
        if key not in known:
            reject(f"{what} does not know {key!r}. It takes: {names}.")
    return value


def string_fields(
    what: str,
    fields: Mapping[object, object],
    required: Collection[str],
    optional: Collection[str] = (),
) -> None:
    """A type checker would refuse these: a required string left out, or a value that is none."""
    for key in (*required, *(key for key in optional if key in fields)):
        if not isinstance(fields.get(key), str):
            reject(f"{what}.{key} must be a string.")


def check_list(name: str, value: object) -> None:
    """A ``str`` is refused too: it is a sequence of its letters."""
    if not is_list(value):
        reject(f"{name} must be a list or tuple, not {type(value).__name__}.")


def check_filter(name: str, value: object) -> None:
    """An empty list is refused too: the API would read it as no filter at all."""
    check_list(name, value)
    if not value:
        reject(f"{name} is an empty list. Leave it out for the default ones.")


def check_mapping(name: str, value: object) -> None:
    if not is_mapping(value):
        reject(f"{name} must be a dict, not {type(value).__name__}.")


def strings(name: str, value: object) -> list[str]:
    """A list or tuple of strings. A ``str`` is refused: it is a sequence of its letters."""
    if is_list(value):
        found = [item for item in value if isinstance(item, str)]
        if len(found) == len(value):
            return found
    msg = f"{name} must be a list or tuple of strings."
    raise BadInputError(msg)
