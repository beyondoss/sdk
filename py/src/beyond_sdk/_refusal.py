"""What the pure modules raise until it is joined to the generated errors."""

from collections.abc import Mapping


class Refusal(Exception):
    """A refusal with its code, its message and what to do next."""

    def __init__(
        self,
        code: str,
        message: str,
        hint: str,
        details: Mapping[str, str | None] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint
        self.details: Mapping[str, str | None] = dict(details or {})
