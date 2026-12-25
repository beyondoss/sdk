"""``python tools/generate [--check]``: ``src/beyond_sdk`` from ``specs/``.

With ``--check`` nothing is written, and it fails if a committed file differs.
"""

from __future__ import annotations

import argparse
import difflib
import re
import subprocess
import sys
from pathlib import Path

import emit
import msgspec
from codes import CODES
from prepare import prepare, record
from render import generate
from spec import load

PY = Path(__file__).resolve().parents[2]
ROOT = PY.parent
PACKAGE = PY / "src" / "beyond_sdk"


def codes_match_typescript() -> None:
    """The codes are the TypeScript SDK's: it is the reference for behaviour."""
    source = (ROOT / "ts/src/core/hints.ts").read_text()
    table = source.split("export const hints", 1)[1].split("\n};", 1)[0]
    theirs = set(re.findall(r"^  (\w+):", table, re.M))
    retryable = source.split("export const retryableCodes", 1)[1].split("]);", 1)[0]
    ours = {c.code for c in CODES}
    wrong = [
        f"codes.py lacks {sorted(theirs - ours)}" if theirs - ours else "",
        f"codes.py has {sorted(ours - theirs)}, which TypeScript lacks" if ours - theirs else "",
    ]
    mine = {c.code for c in CODES if c.retryable}
    if mine != set(re.findall(r'^  "(\w+)",', retryable, re.M)):
        wrong.append("codes.py and retryableCodes disagree on what is retryable")
    if any(wrong):
        raise SystemExit("; ".join(w for w in wrong if w))


def formatted(path: Path, text: str) -> str:
    """As ruff leaves it: imports sorted, then formatted."""
    out = text
    for command in (["check", "--select", "I", "--fix", "--quiet"], ["format", "--quiet"]):
        out = subprocess.run(
            ["ruff", *command, "--stdin-filename", str(path), "-"],
            input=out,
            capture_output=True,
            text=True,
            check=True,
            cwd=PY,
        ).stdout
    return out


def modules() -> dict[Path, str]:
    coverage = record(msgspec.json.decode((ROOT / "specs/coverage.json").read_bytes()))
    out: dict[Path, str] = {}
    for name in ("platform", "guest"):
        source = ROOT / "specs" / f"{name}.json"
        spec = load(prepare(source.read_bytes(), record(coverage.get(name))))
        # The guest's operations are sent by the sandbox's own client: only its types are here.
        module, methods, untagged = generate(
            spec, f"specs/{name}.json", functions=name == "platform"
        )
        if untagged and name == "platform":
            raise SystemExit(f"nothing tells the members of {untagged} apart")
        out[PACKAGE / "_generated" / f"{name}.py"] = module
        if name == "platform":
            out[PACKAGE / "api.py"] = emit.types(module)
            out[PACKAGE / "_async" / "api.py"] = emit.api(methods)
    out[PACKAGE / "errors.py"] = emit.errors()
    out[PACKAGE / "_generated" / "__init__.py"] = emit.HEAD
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    check = msgspec.convert(vars(parser.parse_args()), dict[str, bool])["check"]
    codes_match_typescript()
    wanted = {path: formatted(path, text) for path, text in modules().items()}
    stale: list[str] = []
    for path, text in wanted.items():
        have = path.read_text() if path.exists() else ""
        if have == text:
            continue
        if not check:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            continue
        name = str(path.relative_to(ROOT))
        lines = difflib.unified_diff(
            have.splitlines(), text.splitlines(), name, "generated", lineterm=""
        )
        stale.append("\n".join(list(lines)[:20]))
    stale += [
        f"{p.relative_to(ROOT)} is not generated"
        for p in (PACKAGE / "_generated").glob("*.py")
        if p not in wanted
    ]
    if stale:
        print("\n".join(stale), file=sys.stderr)
        raise SystemExit("generated code is not current: run `mise run generate:py`")


main()
