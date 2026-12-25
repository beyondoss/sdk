"""``python tools/mistakes/check.py``: every checker refuses each program of ``mistakes.py``."""

from __future__ import annotations

import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from itertools import repeat
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).parent
PY = HERE.parents[1]
MARK = re.compile(r"#\s*mistake:\s*([\w-]+)(?:, pyright says (.+))?$")
#: How each checker names the line of an error.
ERROR = {
    "pyright": r"wrong\.py:(\d+):\d+ - error",
    "mypy": r"wrong\.py:(\d+): error",
    "ty": r"wrong\.py:(\d+):\d+: error",
    "pyrefly": r"ERROR wrong\.py:(\d+):",
}


def commands(file: Path, config: Path) -> dict[str, list[str]]:
    python = sys.executable
    return {
        "pyright": ["pyright", "--pythonpath", python, "--project", str(config)],
        "mypy": [
            "mypy",
            "--strict",
            "--python-version",
            "3.11",
            "--no-incremental",
            "--config-file",
            "",
            str(file),
        ],
        "ty": [
            "ty",
            "check",
            "--output-format",
            "concise",
            "--python",
            sys.prefix,
            "--python-version",
            "3.11",
            str(file),
        ],
        "pyrefly": [
            "pyrefly",
            "check",
            "--python-interpreter-path",
            python,
            "--preset",
            "strict",
            "--output-format",
            "min-text",
            str(file),
        ],
    }


def refused(tool: str, command: list[str], folder: Path) -> tuple[set[int], str]:
    """The lines of the file with an error, and what the checker said."""
    done = subprocess.run(command, cwd=folder, capture_output=True, text=True, check=False)
    said = done.stdout + done.stderr
    found = re.findall(ERROR[tool], said)
    if done.returncode and not found:
        msg = f"{command[0]} failed without naming a line:\n{said}"
        raise SystemExit(msg)
    return {int(line) for line in found}, said


def check(folder: Path, lines: list[str]) -> dict[str, tuple[set[int], str]]:
    file, config = folder / "wrong.py", folder / "pyrightconfig.json"
    file.write_text("\n".join(lines) + "\n")
    config.write_text(
        '{"typeCheckingMode": "strict", "pythonVersion": "3.11", "include": ["wrong.py"]}'
    )
    found = commands(file, config)
    with ThreadPoolExecutor() as pool:
        results = pool.map(refused, found.keys(), found.values(), repeat(folder))
        return dict(zip(found, results, strict=True))


def main() -> None:
    lines = (HERE / "mistakes.py").read_text().splitlines()
    found = {n: m for n, line in enumerate(lines, 1) if (m := MARK.search(line))}
    marks = {n: m[1] for n, m in found.items()}
    failures: list[str] = []
    with TemporaryDirectory(dir=PY / ".venv") as made:
        folder = Path(made)
        wrong = check(folder, lines)
        for tool, (errors, _) in wrong.items():
            failures += [f"{tool} accepts {name}" for n, name in marks.items() if n not in errors]
        said = wrong["pyright"][1]
        for n, mark in found.items():
            line = rf"wrong\.py:{n}:\d+ - error: [^\n]*"
            if mark[2] is not None and not re.search(line + re.escape(mark[2]), said):
                failures.append(f"pyright does not say {mark[2]} for {mark[1]}")
        # Blank lines in their place, so that the line numbers stay.
        clean = ["" if n in marks else line for n, line in enumerate(lines, 1)]
        for tool, (errors, said) in check(folder, clean).items():
            if errors:
                failures.append(f"{tool} refuses the file without its mistakes:\n{said}")
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"{len(marks)} mistakes, each refused by pyright, mypy, ty and pyrefly")


main()
