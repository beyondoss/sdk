"""The base of every failure the SDK raises. The subclasses, one per code, are in ``errors``."""

from __future__ import annotations

from typing import ClassVar


def _restore(
    cls: type[BeyondError], args: tuple[object, ...], state: dict[str, object]
) -> BeyondError:
    error = cls.__new__(cls)
    error.args = args
    error.__dict__.update(state)
    return error


class BeyondError(Exception):
    """Every failure the SDK raises. Catch a subclass, such as ``NotFoundError``, for one code."""

    #: The API's code, or the sandbox's, or the SDK's own.
    code: ClassVar[str]
    default_hint: ClassVar[str]
    #: Whether the same call can simply be made again.
    retryable: bool = False

    def __init__(
        self, message: str, *, status: int | None = None, request_id: str | None = None
    ) -> None:
        super().__init__(message)
        #: What to do next.
        self.hint: str = self.default_hint
        #: The HTTP status, when an answer caused it.
        self.status: int | None = status
        #: The API's ID of the request, to quote to support.
        self.request_id: str | None = request_id
        #: On a create, fork, snapshot or restart whose answer never came: call again with the
        #: same options and this key, and you get what was made instead of a second one.
        self.idempotency_key: str | None = None
        #: The name of the sandbox such a ``create`` asked for.
        self.sandbox_name: str | None = None
        #: The sandboxes made before the connection or the API failed the call. They still exist.
        self.sandbox_ids: tuple[str, ...] = ()
        self.snapshot_id: str | None = None
        self.build_id: str | None = None

    def __reduce__(
        self,
    ) -> tuple[object, tuple[type[BeyondError], tuple[object, ...], dict[str, object]]]:
        # ``Exception`` would pickle the arguments only, and lose every field.
        return _restore, (type(self), self.args, self.__dict__)
