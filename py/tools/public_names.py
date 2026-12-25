"""Check that every type a public signature names can be imported from ``beyond_sdk``.

``python tools/public_names.py``. ``pyright --verifytypes`` says that a type is known, not that a
user can name it. It also fails if ``typing.get_type_hints`` cannot resolve a public signature.
"""

from __future__ import annotations

import ast
import inspect
import sys
import typing
from collections.abc import Callable, Iterator
from typing import get_overloads

import beyond_sdk
from beyond_sdk import api, errors

#: Names a user has from the standard library and ``httpx2``.
ELSEWHERE = frozenset(
    {
        "None",
        "bool",
        "int",
        "float",
        "str",
        "bytes",
        "object",
        "tuple",
        "list",
        "dict",
        "type",
        "builtins",
        "datetime",
        "timedelta",
        "httpx2",
        "re",
        "Mapping",
        "Sequence",
        "Callable",
        "Coroutine",
        "Iterator",
        "AsyncIterator",
        "AbstractAsyncContextManager",
        "AbstractContextManager",
        "Generator",
        "Literal",
        "Self",
        "Never",
        "TimeoutError",
        "Exception",
        "BaseException",
        "TracebackType",
        "ClassVar",
        "T",
        "C",
        "P",
        # Each checker shows what it stands for: ``create`` returns the sandbox itself.
        "Pending",
    }
)


def _named(annotation: object) -> Iterator[str]:
    """The names an annotation spells, without what is written inside ``Literal``."""
    if not isinstance(annotation, str):
        return
    stack: list[ast.AST] = [ast.parse(annotation, mode="eval")]
    while stack:
        node = stack.pop()
        if isinstance(node, ast.Name):
            yield node.id
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            yield from _named(node.value)
        if isinstance(node, ast.Subscript) and ast.unparse(node.value) == "Literal":
            continue
        stack += ast.iter_child_nodes(node)


def _signatures(kind: type) -> Iterator[tuple[str, object]]:
    """Each public member's name, with each annotation of it."""
    for owner in kind.__mro__:
        if not owner.__module__.startswith("beyond_sdk"):
            continue
        for name, annotation in inspect.get_annotations(owner).items():
            if not name.startswith("_"):
                yield f"{kind.__name__}.{name}", annotation
        if owner is kind:
            typing.get_type_hints(vars(kind).get("__init__", kind))
        for name, member in vars(owner).items():
            if name.startswith("_") and name != "__init__":
                continue
            found: object = getattr(member, "fget", getattr(member, "__func__", member))
            if not inspect.isfunction(found):
                continue
            plain: Callable[..., object] = inspect.unwrap(found)
            for overload in (*get_overloads(plain), plain):
                each: object = getattr(overload, "__func__", overload)
                if not inspect.isfunction(each):
                    continue
                # A dataclass's own ``__init__`` is written by the standard library, not here.
                if not each.__code__.co_filename.startswith("<"):
                    typing.get_type_hints(each)  # raises for a name that is not there at run time
                for annotation in inspect.get_annotations(each).values():
                    yield f"{kind.__name__}.{name}", annotation


def main() -> None:
    exported: set[str] = set()
    for module in (beyond_sdk, api, errors):
        names: list[str] = module.__all__
        exported.update(names)
    missing: dict[str, str] = {}
    looked = 0
    for name in sorted(exported):
        kind: object = getattr(beyond_sdk, name, None)
        if not isinstance(kind, type) or not kind.__module__.startswith("beyond_sdk."):
            continue
        for where, annotation in _signatures(kind):
            looked += 1
            for word in _named(annotation):
                if word not in exported and word not in ELSEWHERE:
                    missing.setdefault(word, where)
    if missing:
        sys.exit("\n".join(f"{w} is not exported: {at} names it" for w, at in missing.items()))
    print(f"{looked} public annotations name only types that can be imported")


main()
