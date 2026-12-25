"""The one place an error of the engine becomes a ``BeyondError``. No I/O.

``tools/engine_errors.py`` fails when the engine has a code or a class that is not here.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final

import beyond_execd as execd
from beyond_execd import errors as engine

from beyond_sdk import errors as ours
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk.errors import BeyondError

#: What the gateway in front of a sandbox answers that the engine does not know.
_GATEWAY: Final[dict[str, type[BeyondError]]] = {
    "bad_gateway": ours.UnavailableError,
    "bad_request": ours.BadInputError,
    "method_not_allowed": ours.NotOfferedError,
    "internal": ours.InternalError,
    "unavailable": ours.UnavailableError,
}

#: The gateway lost the answer: unlike a 503, the request may have run.
_ANSWER_LOST_HINT = "It may have run: check the effect before repeating a change."
#: A ``not_found`` from a sandbox itself is a path.
_MISSING_PATH_HINT = (
    "Check the path with sandbox.files.list() on its folder; sandbox.files.stat() gives None for "
    "a missing one."
)
#: The body of a streamed write never left whole, so nothing changed.
_NOTHING_WRITTEN_HINT = "Write it again, with a new stream."
#: The classes whose code says nothing, by what the sandbox's service answered.
_UNAVAILABLE = frozenset({502, 503, 504})


#: Each code of the engine and the class a program catches. ``endpoint`` goes by the status and
#: ``unknown`` by the word the sandbox sent.
CODES: Final[dict[engine.ErrorCode, type[BeyondError]]] = {
    "archive_conflict": ours.ArchiveConflictError,
    "command_failed": ours.CommandFailedError,
    "conflict": ours.ConflictError,
    "connect": ours.TransportError,
    "cursor_query_mismatch": ours.CursorQueryMismatchError,
    "directory_not_empty": ours.DirectoryNotEmptyError,
    "disk_full": ours.DiskFullError,
    "ended_before_output": ours.EndedBeforeOutputError,
    "forbidden": ours.ForbiddenError,
    "gap": ours.GapError,
    "internal_error": ours.InternalError,
    "invalid_archive": ours.InvalidArchiveError,
    "invalid_framing": ours.BadInputError,
    "invalid_idempotency_key": ours.InvalidIdempotencyKeyError,
    "invalid_job_id": ours.InvalidJobIdError,
    "invalid_job_name": ours.InvalidJobNameError,
    "invalid_notify": ours.InvalidNotifyError,
    "invalid_pty": ours.InvalidPtyError,
    "invalid_query": ours.InvalidQueryError,
    "invalid_request": ours.BadInputError,
    "invalid_retain_bytes": ours.InvalidRetainBytesError,
    "io_error": ours.IoError,
    "is_directory": ours.IsDirectoryError,
    "job_ended": ours.JobEndedError,
    "job_exists": ours.JobExistsError,
    "job_failed": ours.CommandFailedError,
    "job_not_found": ours.JobNotFoundError,
    "job_starting": ours.JobStartingError,
    "key_conflict": ours.KeyConflictError,
    "mark_mismatch": ours.MarkMismatchError,
    "missing_path": ours.BadInputError,
    "missing_scope": ours.BadInputError,
    "name_taken": ours.NameTakenError,
    "no_stdin": ours.NoStdinError,
    "no_terminal": ours.NoTerminalError,
    "no_terminal_free": ours.NoTerminalFreeError,
    "not_a_directory": ours.PathNotADirectoryError,
    "not_found": ours.NotFoundError,
    "not_implemented": ours.NotAvailableError,
    "not_offered": ours.NotOfferedError,
    "output_lost": ours.OutputLostError,
    "output_too_large": ours.OutputTooLargeError,
    "overloaded": ours.OverloadedError,
    "path_stuck": ours.UnavailableError,
    "permission_denied": ours.PermissionDeniedError,
    "precondition_failed": ours.PreconditionFailedError,
    "protocol": ours.ProtocolError,
    "range_not_satisfiable": ours.BadInputError,
    "read_failed": ours.ReadFailedError,
    "request_timeout": ours.RequestTimeoutError,
    "retain_over_budget": ours.RetainOverBudgetError,
    "retiring": ours.RetiringError,
    "sandbox_gone": ours.SandboxGoneError,
    "search_busy": ours.SearchBusyError,
    "session_ended": ours.SessionEndedError,
    "spawn_failed": ours.SpawnFailedError,
    "stale_writer": ours.StdinTakenError,
    "stdin_closed": ours.StdinClosedError,
    "stdin_timeout": ours.RequestTimeoutError,
    "survivors": ours.ConflictError,
    "terminal_has_no_eof": ours.TerminalHasNoEofError,
    "terminal_hung_up": ours.TerminalHungUpError,
    "terminal_stalled": ours.TerminalStalledError,
    "too_large": ours.TooLargeError,
    "too_many_writes": ours.TooManyWritesError,
    "transport": ours.TransportError,
    "unauthorized": ours.UnauthorizedError,
    "unknown_field": ours.BadInputError,
    "unsupported_signal": ours.UnsupportedSignalError,
    "wait_timeout": ours.WaitTimeoutError,
}

#: The classes of the engine whose error carries what it is about: see ``_with_fields``.
WITH_FIELDS: Final = (
    engine.JobGoneError,
    engine.JobExistsError,
    engine.JobRunningError,
    engine.KeyConflictError,
    engine.StdinClosedError,
    engine.StdinGapError,
    engine.OutputLostError,
    engine.EndedBeforeOutputError,
    engine.InvalidQueryError,
)


#: Why stdin takes no input, by the engine's code, in TypeScript's words.
_NO_INPUT: Final = {"no_stdin": "never_opened", "terminal_hung_up": "hung_up"}
#: A signal's number in a sandbox, which is Linux, and its name.
_SIGNALS: Final = {
    1: "SIGHUP",
    2: "SIGINT",
    3: "SIGQUIT",
    6: "SIGABRT",
    7: "SIGBUS",
    8: "SIGFPE",
    9: "SIGKILL",
    10: "SIGUSR1",
    11: "SIGSEGV",
    12: "SIGUSR2",
    13: "SIGPIPE",
    14: "SIGALRM",
    15: "SIGTERM",
}


def how_it_ended(end: execd.JobEnd) -> tuple[int | None, str | None]:
    """The exit code, or the name of the signal. Both are ``None`` for a job that was lost."""
    if isinstance(end, execd.JobExited):
        return end.exit_code, None
    if isinstance(end, execd.JobKilled):
        return None, _SIGNALS.get(end.signal, str(end.signal))
    return None, None


@dataclass(frozen=True, slots=True)
class ErrorContext:
    """What a message needs to name the sandbox instead of its address."""

    id: str
    #: The address requests went to, when one is known.
    url: str | None

    def named(self, message: str) -> str:
        """``message`` without the address of the sandbox, or the engine's words for it."""
        here = f"sandbox {self.id}"
        if self.url:
            message = re.sub(re.escape(self.url.rstrip("/")) + r"/?", here, message)
        # Only the engine's own phrases: a message also quotes the caller's paths.
        message = re.sub(r"(returned [0-9]{3}: )execd: ", r"\1", message)
        return message.replace("the sandbox's execd", "the sandbox")


def _by_status(status: int | None) -> type[BeyondError]:
    if status is None:
        return ours.EndpointError
    if 300 <= status < 400:
        return ours.ProtocolError
    if status == 429:
        return ours.RateError
    # A 404 with no code is the edge's: a sandbox says what it did not find.
    if status == 404 or status in _UNAVAILABLE:
        return ours.UnavailableError
    return ours.InternalError if status == 500 else ours.EndpointError


def _by_word(error: execd.ExecdError, message: str) -> BeyondError:
    """A code the engine does not know: the gateway's, one of ours, or one newer than both."""
    word = error.api_code
    found = _GATEWAY.get(word) or ours.ERRORS.get(word)
    if found is None:
        return ours.UnknownCodeError(message, api_code=word, status=error.status)
    return found(message, status=error.status)


def _with_fields(error: execd.ExecdError, message: str) -> BeyondError | None:  # noqa: PLR0911
    """The errors whose class carries what they are about."""
    status = error.status
    if isinstance(error, engine.JobGoneError):
        return ours.JobNotFoundError(message, job_id=error.id, status=status)
    if isinstance(error, engine.JobExistsError):
        return ours.JobExistsError(message, job_id=error.id, status=status)
    if isinstance(error, engine.JobRunningError):
        return ours.JobRunningError(message, job_id=error.id, status=status)
    if isinstance(error, engine.KeyConflictError):
        return ours.KeyConflictError(message, job_id=error.id, status=status)
    if isinstance(error, engine.StdinClosedError):
        reason = _NO_INPUT.get(error.code, "closed")
        return ours.StdinClosedError(message, reason=reason, written=error.written, status=status)
    if isinstance(error, engine.StdinGapError):
        return ours.GapError(message, written=error.written, status=status)
    if isinstance(error, engine.OutputLostError):
        return ours.OutputLostError(
            message, lost_bytes=error.dropped, offset=error.offset, status=status
        )
    if isinstance(error, engine.EndedBeforeOutputError):
        exit_code, signal = how_it_ended(error.end)
        return ours.EndedBeforeOutputError(
            message,
            job_id=error.id,
            exit_code=exit_code,
            signal=signal,
            output_tail=error.output,
            status=status,
        )
    if isinstance(error, engine.InvalidQueryError):
        return ours.InvalidQueryError(message, at=error.at, status=status)
    return None


def translate(error: execd.ExecdError, sandbox: ErrorContext) -> BeyondError:
    """``error`` as ours, to be raised ``from`` it.

    The engine's frames are dropped from ``error``: they hold what was sent.

    Returns:
        The error to raise, which keeps whether it is retryable.
    """
    drop_tracebacks(error)
    message = sandbox.named(error.message)
    if error.nothing_written:
        message = f"{message.removesuffix('.')}. Nothing was written."
    made = _with_fields(error, message)
    if made is None and error.code == "unknown":
        made = _by_word(error, message)
    if made is None:
        found = CODES.get(error.code) or _by_status(error.status)
        made = found(message, status=error.status)
    if error.nothing_written:
        made.hint = _NOTHING_WRITTEN_HINT
    elif error.status in (502, 504):
        made.hint = _ANSWER_LOST_HINT
    elif isinstance(made, ours.NotFoundError):
        made.hint = _MISSING_PATH_HINT
    made.retryable = error.retryable or (error.status == 404 and error.code == "endpoint")
    return made


def may_have_run(error: execd.ExecdError) -> bool:
    """Whether what failed so may still have been carried out: the one answer for every call.

    No only when something proves it: no connection was made, the request is not valid or not
    offered, a 4xx or a 503, or the sandbox's own word that no process started or no byte fit.

    Returns:
        ``False`` only when it cannot have been carried out.
    """
    never = (engine.ConnectError, engine.InvalidRequestError, engine.NotOfferedError)
    # A stream's body that never left whole cannot have changed the file.
    if isinstance(error, never) or error.nothing_written:
        return False
    status = error.status
    # With no answer, only these leave it open: the rest never left this side.
    if status is None:
        lost = (engine.TransportError, engine.RequestTimeoutError, engine.ProtocolError)
        return isinstance(error, lost)
    if 400 <= status < 500 or status == 503:
        return False
    return not isinstance(error, engine.SpawnFailedError | engine.DiskFullError)


def change_error(
    error: execd.ExecdError,
    sandbox: ErrorContext,
    what: str,
    hint: str,
    *,
    job_id: str | None = None,
) -> BeyondError:
    """For a failed change: ``outcome_unknown`` whenever it may have been made.

    ``hint`` says what to look at before sending it again.

    Returns:
        The error to raise.
    """
    if not may_have_run(error):
        return translate(error, sandbox)
    drop_tracebacks(error)
    message = f"No answer says whether {what} was carried out: it may or may not have been."
    made = ours.OutcomeUnknownError(message, job_id=job_id, status=error.status)
    made.hint = hint
    return made


def command_error(error: execd.ExecdError, sandbox: ErrorContext, program: str) -> BeyondError:
    """For a command that failed with no result."""
    if isinstance(error, engine.TooLargeError):
        drop_tracebacks(error)
        return ours.OutputTooLargeError(
            "The command ran, and its output was too large to return.", status=error.status
        )
    if not may_have_run(error):
        made = translate(error, sandbox)
        if isinstance(made, ours.SpawnFailedError) and " " in program:
            made.hint = (
                'The command is one program, not a shell line: run it as ["sh", "-c", line], '
                "or use shell()."
            )
        return made
    drop_tracebacks(error)
    unknown = ours.OutcomeUnknownError(
        f"The answer for a command on sandbox {sandbox.id} never came: it may or may not have run.",
        status=error.status,
    )
    unknown.hint = "Check what it changed before running it again."
    return unknown


def is_missing(error: execd.ExecdError, path: str) -> bool:
    """A missing path, as the sandbox says it: not a sandbox that is gone.

    Returns:
        Whether there was nothing at ``path``.
    """
    if error.status == 403:
        return False
    if isinstance(error, engine.RemoteFileNotFoundError):
        return True
    # ``file/`` names nothing, but saying it was deleted would be untrue of ``file``.
    return isinstance(error, engine.RemoteNotADirectoryError) and not path.endswith("/")
