"""A value that shows as `[redacted]` wherever it is printed, logged or dumped."""

from typing import Never, Self, final

_HIDDEN = "[redacted]"


@final
class Secret:
    """Holds a secret. Only `reveal()` gives it back.

    It lives in a closure, not an attribute, so `vars`, `pprint` and debuggers
    that walk fields find nothing. It cannot be pickled.
    """

    __slots__ = ("_reveal",)

    def __init__(self, value: str) -> None:
        def reveal() -> str:
            return value

        self._reveal = reveal

    def reveal(self) -> str:
        """The plain value. Don't log it."""
        return self._reveal()

    def __repr__(self) -> str:
        return _HIDDEN

    def __str__(self) -> str:
        return _HIDDEN

    def __format__(self, spec: str) -> str:
        return format(_HIDDEN, spec)

    def __reduce__(self) -> Never:
        raise TypeError("A Secret cannot be pickled.")

    def __copy__(self) -> Self:
        return self

    def __deepcopy__(self, memo: object) -> Self:
        return self
