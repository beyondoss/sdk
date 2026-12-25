"""The base of every failure the SDK raises. The subclasses, one per code, are in ``errors``."""

from __future__ import annotations

from typing import ClassVar

#: What an uncaught error's note shows, so a change to one of them rewrites it.
_SHOWN = frozenset({"hint", "request_id", "api_code", "exit_code", "output_tail"})


def _restore(
    cls: type[BeyondError], args: tuple[object, ...], state: dict[str, object]
) -> BeyondError:
    error = cls.__new__(cls)
    error.args = args
    error.__dict__.update(state)
    # A copy's ``add_note`` must not add to the original's.
    notes = getattr(error, "__notes__", None)
    if notes is not None:
        error.__dict__["__notes__"] = list(notes)
    return error


class BeyondError(Exception):
    """Every failure the SDK raises. Catch a subclass, such as ``NotFoundError``, for one code.

    An uncaught one prints what to do next under its message, as exception notes.
    """

    #: The API's code, or the sandbox's, or the SDK's own.
    code: ClassVar[str]
    default_hint: ClassVar[str]
    #: Whether the same call can simply be made again.
    retryable: bool = False

    def __init__(
        self, message: str, *, status: int | None = None, request_id: str | None = None
    ) -> None:
        super().__init__(message)
        #: The HTTP status, when an answer caused it.
        self.status: int | None = status
        #: The API's ID of the request, to quote to support.
        self.request_id: str | None = request_id
        #: What to do next.
        self.hint: str = self.default_hint
        #: On a create, fork, snapshot or restart whose answer never came: call again with the
        #: same options and this key, and you get what was made instead of a second one.
        self.idempotency_key: str | None = None
        #: The name of the sandbox such a ``create`` asked for.
        self.sandbox_name: str | None = None
        #: The sandboxes made before the connection or the API failed the call. They still exist.
        self.sandbox_ids: tuple[str, ...] = ()
        self.snapshot_id: str | None = None
        self.build_id: str | None = None

    def __setattr__(self, name: str, value: object) -> None:
        super().__setattr__(name, value)
        if name in _SHOWN:
            self._note()

    def _note(self) -> None:
        """Writes the SDK's note, in place of its last one and ahead of the caller's own."""
        shown = self.__dict__
        lines = [f"hint: {shown['hint']}"] if shown.get("hint") else []
        lines.append(f"code: {shown.get('api_code') or self.code}")
        request_id = shown.get("request_id")
        # An internal error has it in its message already.
        if request_id and str(request_id) not in str(self):
            lines.append(f"request ID: {request_id}")
        if shown.get("exit_code") is not None:
            lines.append(f"exit code: {shown['exit_code']}")
        if shown.get("output_tail"):
            lines.append(f"end of the output:\n{str(shown['output_tail']).rstrip()}")
        note = "\n".join(lines)
        notes: list[str] = shown.setdefault("__notes__", [])
        last = shown.get("_sdk_note")
        if last in notes:
            notes[notes.index(last)] = note
        else:
            notes.insert(0, note)
        shown["_sdk_note"] = note

    def __reduce__(
        self,
    ) -> tuple[object, tuple[type[BeyondError], tuple[object, ...], dict[str, object]]]:
        # ``Exception`` would pickle the arguments only, and lose every field.
        return _restore, (type(self), self.args, self.__dict__)
