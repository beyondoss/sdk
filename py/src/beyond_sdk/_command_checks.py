"""The arguments of a command and what its answer means. No I/O."""

from __future__ import annotations

from dataclasses import dataclass, field

import beyond_execd as execd

from beyond_sdk._checks import is_list, is_mapping, reject
from beyond_sdk._models.commands import ExecResult, KilledProcess
from beyond_sdk._models.times import Duration, duration
from beyond_sdk.errors import BeyondError, CommandFailedError, CommandTimeoutError

_KILLED_HINT = (
    "What the command left running was stopped when it ended. To keep a program running, start it "
    "with sandbox.jobs.start()."
)
_SHELL_HINT = (
    'The command is one program, not a shell line: run it as ["sh", "-c", line], or use shell().'
)
_OOM_HINT = (
    "Out of memory. The kernel stopped a program in this command. Use less memory, or give the "
    "sandbox more (`memory_mb`)."
)
#: How much of the end of its output a failed command's error carries.
_TAIL_BYTES = 4096
#: What a shell, and the sandbox, answer for a program that is not there.
_NOT_FOUND = 127


@dataclass(frozen=True, slots=True, kw_only=True)
class Command:
    """A command whose arguments have been checked."""

    argv: tuple[str, ...]
    cwd: str | None
    #: Not in a ``repr``: a traceback's locals show it.
    env: dict[str, str] | None = field(repr=False)
    timeout: float | None

    @property
    def program(self) -> str:
        return self.argv[0]


def _words(command: object) -> tuple[str, ...]:
    # A str is a sequence of str to Python: without this "ls -la" runs a program named "l".
    if isinstance(command, str | bytes):
        reject(
            'command must be a list, such as ["ls", "-la"]. For a line of shell, use '
            'shell("ls -la").'
        )
    words: tuple[str, ...] = ()
    if is_list(command):
        words = tuple(word for word in command if isinstance(word, str))
    if not (is_list(command) and len(words) == len(command) and words and words[0]):
        reject("command must be a list of strings: the program to run, then each argument.")
    return words


def _variables(env: object) -> dict[str, str] | None:
    if env is None:
        return None
    out: dict[str, str] = {}
    if is_mapping(env):
        out = {
            name: value
            for name, value in env.items()
            if isinstance(name, str) and isinstance(value, str)
        }
    if not (is_mapping(env) and len(out) == len(env)):
        env, out = None, {}  # their values must not be in a traceback
        reject("env must map each name to a string.")
    return out


def checked_command(command: object, cwd: object, env: object, timeout: Duration | None) -> Command:
    """The command, or ``BadInputError``. Nothing is sent for a mistake."""
    try:
        words = _words(command)
        variables = _variables(env)
    finally:
        env = None
    if cwd is not None and not isinstance(cwd, str):
        reject("cwd must be a path, as a string.")
    seconds = None if timeout is None else duration("timeout", timeout)
    limit = None if seconds == float("inf") else seconds
    return Command(argv=words, cwd=cwd, env=variables, timeout=limit)


def check_script(script: object) -> None:
    if not isinstance(script, str):
        reject("script must be a line or lines of shell, as one string.")


def check_stdin(stdin: object) -> None:
    if stdin is not None and not isinstance(stdin, str | bytes):
        stdin = None
        reject("stdin must be a str or bytes.")


def check_flag(name: str, value: object) -> None:
    if not isinstance(value, bool):
        reject(f"{name} must be True or False.")


def output_tail(data: bytes) -> str:
    """The end of ``data`` as text, not starting inside a character."""
    start = max(0, len(data) - _TAIL_BYTES)
    while start and start < len(data) and data[start] & 0xC0 == 0x80:
        start += 1
    return data[start:].decode("utf-8", "replace")


def shell_hint(error: BeyondError, program: str) -> BeyondError:
    """A program that was not found, named with a space, was meant for a shell."""
    if " " in program:
        error.hint = _SHELL_HINT
    return error


def memory_hint(error: BeyondError, *, oom_killed: bool | None) -> BeyondError:
    """``error`` of a command that failed, saying so if it ran out of memory."""
    if oom_killed is True:
        error.hint = _OOM_HINT
    return error


def exec_result(ran: execd.ExecResult) -> ExecResult:
    killed = tuple(KilledProcess(argv0=each.argv0, pid=each.pid) for each in ran.background)
    return ExecResult(
        exit_code=ran.exit_code,
        stdout=ran.stdout_text,
        stderr=ran.stderr_text,
        stdout_bytes=ran.stdout,
        stderr_bytes=ran.stderr,
        killed=killed,
        hint=_KILLED_HINT if killed else None,
        oom_killed=ran.oom_killed,
    )


def timed_out(
    command: Command, stdout: str = "", stderr: str = "", *, oom_killed: bool | None
) -> CommandTimeoutError:
    """For a command the sandbox stopped at its time limit."""
    limit = 0.0 if command.timeout is None else command.timeout
    msg = f"{command.program} was stopped after {limit:g} s, its limit."
    return CommandTimeoutError(
        msg, timeout=limit, stdout=stdout, stderr=stderr, oom_killed=oom_killed
    )


def finished(command: Command, ran: execd.ExecResult, *, check: bool) -> ExecResult:
    """The result of a command that ran, or the error it asks for."""
    result = exec_result(ran)
    if ran.timed_out and command.timeout is not None:
        raise timed_out(command, result.stdout, result.stderr, oom_killed=ran.oom_killed)
    if check and result.exit_code != 0:
        error = CommandFailedError(
            f"{command.program} exited with code {result.exit_code}.",
            exit_code=result.exit_code,
            output_tail=output_tail(result.stderr_bytes or result.stdout_bytes),
            result=result,
            oom_killed=result.oom_killed,
        )
        if result.exit_code == _NOT_FOUND:
            raise shell_hint(error, command.program)
        raise memory_hint(error, oom_killed=result.oom_killed)
    return result
