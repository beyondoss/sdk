"""A value that shows as `[redacted]` wherever it is printed, logged or dumped."""

from typing import Never, Self, final

_HIDDEN = "[redacted]"


@final
class Secret:
    """A value that shows as ``[redacted]`` wherever it is printed, logged or formatted.

    Only ``reveal()`` gives it back. It cannot be pickled.

    Args:
        value: The value to hide.
    """

    __slots__ = ("_reveal",)

    def __init__(self, value: str) -> None:
        def reveal() -> str:
            return value

        self._reveal = reveal

    def reveal(self) -> str:
        """Return the plain value. Do not log it."""
        return self._reveal()

    def __repr__(self) -> str:
        return _HIDDEN

    def __str__(self) -> str:
        return _HIDDEN

    def __format__(self, spec: str) -> str:
        return format(_HIDDEN, spec)

    def __reduce__(self) -> Never:
        msg = "A Secret cannot be pickled."
        raise TypeError(msg)

    def __copy__(self) -> Self:
        return self

    def __deepcopy__(self, memo: object) -> Self:
        return self


class Hidden(str):
    """A credential as a local variable: a traceback that shows locals shows nothing."""

    __slots__ = ()

    def __repr__(self) -> str:
        return "'[redacted]'"
