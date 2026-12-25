"""``python tools/policy.py``: the rules no other checker knows.

Dependencies come from the public index only, no Git, URL or local source, and no source file
silences a checker.
"""

from __future__ import annotations

import io
import re
import tokenize
import tomllib
from pathlib import Path

PY = Path(__file__).resolve().parents[1]
INDEX = "https://pypi.org/simple"
_IGNORE = re.compile(r"#\s*(type:\s*ignore|pyright:|mypy:|ty:\s*ignore|pyrefly:)")


def table(value: object) -> dict[object, object]:
    return {**value} if isinstance(value, dict) else {}


def rows(value: object) -> list[object]:
    return [*value] if isinstance(value, list) else []


def sources() -> list[str]:
    project = tomllib.loads((PY / "pyproject.toml").read_text())
    wrong: list[str] = []
    if "sources" in table(table(project.get("tool")).get("uv")):
        wrong.append("pyproject.toml: [tool.uv.sources] is not allowed")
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
    for path in sorted([*(PY / "src").rglob("*.py"), *(PY / "tools").rglob("*.py")]):
        wrong += [
            f"{path.relative_to(PY)}:{token.start[0]}: {token.string}"
            for token in tokenize.generate_tokens(io.StringIO(path.read_text()).readline)
            if token.type == tokenize.COMMENT and _IGNORE.search(token.string)
        ]
    return wrong


def main() -> None:
    if wrong := sources() + ignores():
        raise SystemExit("\n".join(wrong))


main()
