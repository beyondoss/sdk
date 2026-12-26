"""What a command did. No I/O."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True, kw_only=True)
class KilledProcess:
    """A program a command started and left running. It was stopped when the command ended.

    Attributes:
        argv0: The name it was started by.
        pid: Its process ID.
    """

    argv0: str
    pid: int


@dataclass(frozen=True, slots=True, kw_only=True)
class ExecResult:
    """What a command did. A non-zero ``exit_code`` is a result, not an error.

    Attributes:
        exit_code: What it exited with: 127 is a missing command or ``cwd``, and signal N gives
            128+N.
        stdout: What it wrote to stdout, as UTF-8. Bytes that are not become U+FFFD.
        stderr: What it wrote to stderr, the same way.
        stdout_bytes: stdout exactly as written.
        stderr_bytes: stderr exactly as written.
        killed: Programs it backgrounded, such as ``server &``. They are no longer running.
        hint: Set when ``killed`` is not empty: what to do instead.
        oom_killed: ``True``: the kernel stopped a program in this command for memory, whatever the
            exit code says. ``False``: it did not. ``None``: this server can't tell.
    """

    exit_code: int
    stdout: str
    stderr: str
    stdout_bytes: bytes
    stderr_bytes: bytes
    killed: tuple[KilledProcess, ...] = ()
    hint: str | None = None
    oom_killed: bool | None = None
