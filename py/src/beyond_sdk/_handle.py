"""The base of the handles the SDK makes: a call gives a program one, it never constructs one."""

from __future__ import annotations

from typing import Never


class SDKHandle:
    """Each subclass makes itself in ``_from_sdk``, which takes what only the SDK has."""

    def __init__(self, _made_by_the_sdk: Never, /) -> None:
        msg = f"{type(self).__name__} is made by the SDK, not constructed."
        raise TypeError(msg)
