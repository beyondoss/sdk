"""A job's arguments and input, and the error of one that failed. No I/O."""

from __future__ import annotations

from typing import Final, TypeGuard

import beyond_execd as execd

from beyond_sdk._checks import reject
from beyond_sdk._command_checks import memory_hint
from beyond_sdk._engine_errors import how_it_ended
from beyond_sdk.errors import (
    BeyondError,
    CommandFailedError,
    OutputTooLargeError,
    WaitTimeoutError,
)

#: The most ``collect`` holds when not told otherwise.
MAX_COLLECT_BYTES: Final = 16 * 1024 * 1024
#: Input is sent in pieces of this size, so that input of any size arrives.
STDIN_PIECE: Final = 64 * 1024


def collect_limit(max_bytes: object) -> int:
    if max_bytes is None:
        return MAX_COLLECT_BYTES
    if isinstance(max_bytes, bool) or not isinstance(max_bytes, int) or max_bytes <= 0:
        reject("max_bytes must be a whole number above 0.")
    return max_bytes


def _is_buffer(value: object) -> TypeGuard[bytes | bytearray | memoryview[int]]:
    return isinstance(value, bytes | bytearray | memoryview)


def input_bytes(data: object) -> bytes:
    """``data`` as bytes. Nothing of it is in a traceback: it may be a password."""
    raw: bytes | None = None
    if isinstance(data, str):
        try:
            raw = data.encode("utf-8")
        except UnicodeError:
            raw = None
    elif _is_buffer(data):
        raw = bytes(data)
    data = None
    if raw is None:
        reject("stdin takes bytes, or a str that is valid UTF-8.")
    return raw


def failed(end: execd.JobEnd) -> bool:
    return how_it_ended(end) != (0, None)


def job_failed(job_id: str, end: execd.JobEnd, output_tail: str | None) -> BeyondError:
    """For a job that was checked and did not exit 0."""
    exit_code, signal = how_it_ended(end)
    if signal is not None:
        how = f"was ended by {signal}"
    elif exit_code is not None:
        how = f"exited with code {exit_code}"
    else:
        how = "was lost: how it ended is not known"
    error = CommandFailedError(
        f"Job {job_id} {how}.",
        exit_code=exit_code,
        signal=signal,
        output_tail=output_tail,
        job_id=job_id,
        oom_killed=end.oom_killed,
    )
    return memory_hint(error, oom_killed=end.oom_killed)


def too_much_output(job_id: str, most: int) -> OutputTooLargeError:
    message = f"Job {job_id} wrote more than the {most} bytes collect() holds. It is untouched."
    error = OutputTooLargeError(message, job_id=job_id)
    error.hint = "Raise max_bytes, or read it in pieces with output(offset=0)."
    return error


def gave_up(what: str, waited: float) -> WaitTimeoutError:
    """For a wait on a job that ran out of time."""
    error = WaitTimeoutError(f"Gave up waiting for {what}.", waited=waited)
    error.hint = "The job carries on: wait again with a longer timeout, or read info()."
    return error
