"""``python tools/examples.py``: the programs of ``examples/`` and ``README.md`` type-check."""

from __future__ import annotations

import re
import subprocess
import tempfile
from pathlib import Path

PY = Path(__file__).parents[1]
_BLOCK = re.compile(r"^```python\n(.*?)^```", re.MULTILINE | re.DOTALL)


def refused(command: list[str], line: str) -> tuple[set[str], str]:
    """The examples a checker finds an error in, and what it said."""
    done = subprocess.run(command, cwd=PY, capture_output=True, text=True, check=False)
    said = done.stdout + done.stderr
    found: set[str] = set(re.findall(line, said))
    if done.returncode and not found:
        msg = f"{command[0]} failed without naming a file:\n{said}"
        raise SystemExit(msg)
    return found, said


def readme_programs(folder: Path) -> list[Path]:
    """Each program of the README as a file, named by the line it starts at."""
    text = (PY / "README.md").read_text(encoding="utf-8")
    made: list[Path] = []
    for block in _BLOCK.finditer(text):
        line = text.count("\n", 0, block.start(1)) + 1
        file = folder / f"readme_line_{line}.py"
        file.write_text(block[1], encoding="utf-8")
        made.append(file)
    if not made:
        msg = "README.md has no program."
        raise SystemExit(msg)
    return made


def check(files: list[str]) -> None:
    checkers = {
        "pyright": (["pyright", *files], r"([\w]+\.py):\d+:\d+ - error"),
        "mypy": (["mypy", *files], r"([\w]+\.py):\d+: error"),
    }
    wrong: list[str] = []
    for checker, (command, line) in checkers.items():
        failing, said = refused(command, line)
        wrong += [f"{checker} refuses {name}" for name in sorted(failing)]
        if failing:
            wrong.append(said)
    if wrong:
        raise SystemExit("\n".join(wrong))
    print(f"{len(files)} examples type-check")


def main() -> None:
    # Under ``examples``, so that the checkers' settings for it hold.
    with tempfile.TemporaryDirectory(dir=PY / "examples", prefix="readme_") as folder:
        programs = [*(PY / "examples").glob("*.py"), *readme_programs(Path(folder))]
        check(sorted(str(path.relative_to(PY)) for path in programs))


main()
