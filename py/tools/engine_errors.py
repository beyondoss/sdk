"""``python tools/engine_errors.py``: every error of ``beyond-execd`` has one of ours.

A new code or class of the engine fails this until ``_engine_errors`` says what it is. It also
fails if one of ours is one of the engine's: the front raises ours, and the engine would read such
an error as its own, or retry it, instead of passing it to the caller.
"""

from __future__ import annotations

from typing import get_args

from beyond_execd import errors as engine

from beyond_sdk import _engine_errors, errors

#: Classes whose code alone says what they are.
BY_CODE = (
    "ArchiveConflictError",
    "AuthError",
    "BusyError",
    "CommandFailedError",
    "ConflictError",
    "ConnectError",
    "DiskFullError",
    "EndpointError",
    "ExecdError",
    "InvalidRequestError",
    "InvalidTypeError",
    "JobFailedError",
    "NotOfferedError",
    "OutputTooLargeError",
    "PartialUploadError",
    "PermissionDeniedError",
    "PreconditionFailedError",
    "ProtocolError",
    "RemoteFileNotFoundError",
    "RemoteIOError",
    "RemoteIsADirectoryError",
    "RemoteNotADirectoryError",
    "RequestTimeoutError",
    "SandboxGoneError",
    "SearchBusyError",
    "SessionEndedError",
    "SpawnFailedError",
    "StdinTakenError",
    "StdinTimeoutError",
    "SurvivorsError",
    "TerminalStalledError",
    "TooLargeError",
    "TransportError",
    "WaitTimeoutError",
)


def classes(base: type[BaseException]) -> set[type[BaseException]]:
    return {base}.union(*(classes(each) for each in base.__subclasses__()))


def main() -> None:
    codes = set(get_args(engine.ErrorCode)) - {"endpoint", "unknown"}
    known = set(_engine_errors.CODES)
    wrong = [f"no class for the code {code}" for code in sorted(codes - known)]
    wrong += [f"the engine has no code {code}" for code in sorted(known - codes)]
    named = {each.__name__ for each in _engine_errors.WITH_FIELDS} | set(BY_CODE)
    public = {each.__name__ for each in classes(engine.ExecdError)}
    public = {name for name in public if not name.startswith("_")}
    wrong += [f"nothing says what {name} is" for name in sorted(public - named)]
    wrong += [f"the engine has no class {name}" for name in sorted(named - public)]
    ours: list[str] = errors.__all__
    for name in ours:
        kind: object = getattr(errors, name)
        if isinstance(kind, type) and issubclass(kind, engine.ExecdError):
            wrong.append(f"{name} is an ExecdError: the engine would take it for its own")
    if wrong:
        raise SystemExit("\n".join(wrong))
    print(f"{len(codes)} codes and {len(public)} classes of the engine, each with one of ours")


main()
