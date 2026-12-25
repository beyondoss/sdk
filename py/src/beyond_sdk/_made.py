"""The base of the handles the SDK makes: a program gets one from a call, never by constructing it."""

from __future__ import annotations

from typing import Never


class SdkMade:
    """Each subclass makes itself in ``__from_sdk__``, which takes what only the SDK has."""

    def __init__(self, made_by_the_sdk: Never, /) -> None:
        raise TypeError(f"{type(self).__name__} is made by the SDK, not constructed.")
