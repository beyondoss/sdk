"""``python tools/policy.py``: the rules no other checker knows.

Dependencies come from the public index only, no Git, URL or local source, and no source file
silences a checker. The folders that both clients share never reach into either one.
"""

from __future__ import annotations

import ast
import io
import re
import tokenize
import tomllib
from pathlib import Path
from typing import Final

PY = Path(__file__).resolve().parents[1]
INDEX = "https://pypi.org/simple"
_IGNORE = re.compile(
    r"#\s*(type:\s*ignore|pyright:|mypy:|ty:\s*ignore|pyrefly:|(ruff|flake8):\s*noqa)"
)


def table(value: object) -> dict[object, object]:
    return {**value} if isinstance(value, dict) else {}


def rows(value: object) -> list[object]:
    return [*value] if isinstance(value, list) else []


def sources() -> list[str]:
    project = tomllib.loads((PY / "pyproject.toml").read_text())
    wrong: list[str] = []
    local = table(table(table(project.get("tool")).get("uv")).get("sources"))
    wrong += [f"pyproject.toml: [tool.uv.sources] {name} is not allowed" for name in local]
    declared = rows(table(project.get("project")).get("dependencies"))
    for group in table(project.get("dependency-groups")).values():
        declared += rows(group)
    wrong += [f"pyproject.toml: `{d}` names a source" for d in declared if "@" in str(d)]
    for package in rows(tomllib.loads((PY / "uv.lock").read_text()).get("package")):
        name, source = table(package).get("name"), table(table(package).get("source"))
        # The project itself is the one local source.
        if name != "beyond-sdk" and source != {"registry": INDEX}:
            wrong.append(f"uv.lock: {name} is not from {INDEX}: {source}")
    return wrong


def ignores() -> list[str]:
    wrong: list[str] = []
    folders = ("src", "tools", "e2e", "examples")
    for path in sorted(file for folder in folders for file in (PY / folder).rglob("*.py")):
        wrong += [
            f"{path.relative_to(PY)}:{token.start[0]}: {token.string}"
            for token in tokenize.generate_tokens(io.StringIO(path.read_text()).readline)
            if token.type == tokenize.COMMENT and _IGNORE.search(token.string)
        ]
    return wrong


#: Used by both clients, so none of it can wait, lock or know which client it serves.
_SHARED: Final = ("_models", "_http", "_sealing")
_ONE_CLIENT: Final = re.compile(
    r"(asyncio|threading|beyond_sdk\._(async|sync|io_async|io_sync))(\.|$)"
)


def _imported(path: Path) -> list[str]:
    """Each module ``path`` imports, ``from a import b`` as ``a.b``."""
    names: list[str] = []
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.Import):
            names += [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            names += [f"{node.module}.{alias.name}" for alias in node.names]
    return names


def layers() -> list[str]:
    return [
        f"{path.relative_to(PY)}: imports {name}, which only one client may"
        for folder in _SHARED
        for path in sorted((PY / "src" / "beyond_sdk" / folder).rglob("*.py"))
        for name in _imported(path)
        if _ONE_CLIENT.match(name)
    ]


def main() -> None:
    if wrong := sources() + ignores() + layers():
        raise SystemExit("\n".join(wrong))


main()
