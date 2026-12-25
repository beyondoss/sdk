"""A spec, before the generator reads it: the changes ``ts/tools/generate`` makes too.

The platform spec numbers component names that collide, in the order the server happens to build
them (``CreateRequestBody3``), so which schema owns a name can change when an unrelated endpoint is
added. Those, and the request and response wrappers, are written out where they are used instead.
Operations ``specs/coverage.json`` leaves out of the SDK are dropped, as is a WebSocket upgrade,
which one HTTP request cannot carry.
"""

from __future__ import annotations

import re

import msgspec

METHODS = ("get", "put", "post", "patch", "delete")
_REF = "#/components/schemas/"


def record(value: object) -> dict[str, object]:
    """``value`` as a JSON object, or an empty one when it is something else."""
    if not isinstance(value, dict):
        return {}
    return msgspec.convert(value, dict[str, object])


def items(value: object) -> list[object]:
    return msgspec.convert(value, list[object]) if isinstance(value, list) else []


def _without_number(name: str) -> str:
    return re.sub(r"\d+$", "", name)


def _unstable(names: list[str]) -> set[str]:
    numbered = {_without_number(n) for n in names if _without_number(n) != n}
    return {
        n
        for n in names
        if _without_number(n) in numbered or re.search(r"(Request|Response)Body$", n)
    }


def _inline(
    value: object, schemas: dict[str, object], gone: set[str], open_: tuple[str, ...]
) -> object:
    if isinstance(value, list):
        return [_inline(v, schemas, gone, open_) for v in items(msgspec.convert(value, object))]
    node = record(value)
    if not node:
        return msgspec.convert(value, object)
    ref = node.get("$ref")
    if isinstance(ref, str) and ref.startswith(_REF):
        name = ref.removeprefix(_REF)
        if name not in gone:
            return node
        if name in open_ or name not in schemas:
            msg = f"cannot inline {ref}: missing or recursive"
            raise ValueError(msg)
        return _inline(schemas[name], schemas, gone, (*open_, name))
    return {k: _inline(v, schemas, gone, open_) for k, v in node.items()}


def _left_out(path: str, operations: dict[str, object], coverage: dict[str, object]) -> object:
    kept: dict[str, object] = {}
    for method, operation in operations.items():
        if method in METHODS:
            entry = record(coverage.get(f"{method.upper()} {path}"))
            if "leftOut" in entry or "101" in record(record(operation).get("responses")):
                continue
        kept[method] = operation
    return kept


def prepare(text: bytes, coverage: dict[str, object]) -> bytes:
    """The spec to generate from, as JSON."""
    document = record(msgspec.json.decode(text))
    components = record(document.get("components"))
    schemas = record(components.get("schemas"))
    gone = _unstable(list(schemas))
    paths = {p: _left_out(p, record(o), coverage) for p, o in record(document.get("paths")).items()}
    components["schemas"] = {n: s for n, s in schemas.items() if n not in gone}
    document["paths"] = paths
    document["components"] = components
    return msgspec.json.encode(_inline(document, schemas, gone, ()))
