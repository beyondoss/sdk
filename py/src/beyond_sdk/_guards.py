"""Narrowing what came from the caller or the API, and refusing it. No I/O."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Never, TypeGuard

from .errors import BadInputError


def is_list(value: object) -> TypeGuard[list[object] | tuple[object, ...]]:
    return isinstance(value, list | tuple)


def is_mapping(value: object) -> TypeGuard[Mapping[object, object]]:
    return isinstance(value, Mapping)


def bad(message: str) -> Never:
    raise BadInputError(message)
