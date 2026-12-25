"""A call as the program that reads a message would write it. No I/O.

It is written on the class for the default client, on the client otherwise, and with ``Async`` names
in async code.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final

#: Each class, and what a client calls it.
_ON_CLIENT: Final = {
    "Sandbox": "sandboxes",
    "Snapshot": "snapshots",
    "Volume": "volumes",
    "Template": "templates",
    "Build": "builds",
}
_CLASS: Final = re.compile(rf"(?<![\w.])({'|'.join(_ON_CLIENT)})(?=\.[a-z_]+)")
_CLIENT: Final = re.compile(r"(?<![\w.])beyond(?=\.[a-z_]+)")


@dataclass(frozen=True, slots=True)
class CallNames:
    """Rewrites ``Sandbox.x`` and ``beyond.x`` in the SDK's own words.

    Never give it the words of the API or of the caller.
    """

    #: The client is the one the class methods make, not one the program made.
    default: bool = True
    #: ``Async`` for the async client.
    prefix: str = ""

    def __call__(self, text: str) -> str:
        if self.default:
            named = _CLASS.sub(lambda found: self.prefix + found[1], text)
            return _CLIENT.sub(f"{self.prefix}Beyond()", named)
        return _CLASS.sub(lambda found: f"beyond.{_ON_CLIENT[found[1]]}", text)
