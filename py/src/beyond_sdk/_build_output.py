"""The live output of a build, and how it goes on from the stored copy. No I/O."""

from __future__ import annotations

import re

#: Says, in the output itself, that it may repeat or miss lines.
SEAM = (
    "\n[beyond: the live output ended here; the stored copy follows and may repeat or miss lines]\n"
)

#: The most one line of the builder's live output may be. A frame holds at most 64 KiB of output.
MOST_LINE = 1024 * 1024

#: Enough of what was given to find its place in the stored copy.
_KEPT = 128 * 1024
#: The copy's first line, itself cut anywhere, and the next that says anything.
_PROOF = re.compile(r"[^\n]*\n+[^\n]+\n")


def _following(given: str, stored: str) -> str | None:
    """What follows the longest end of ``given`` that the cut copy starts with."""
    proof = _PROOF.match(stored)
    if proof is None:
        return None
    at = given.find(proof[0], max(0, len(given) - len(stored)))
    while at >= 0:
        if stored.startswith(given[at:]):
            return stored[len(given) - at :]
        at = given.find(proof[0], at + 1)
    return None


def whole_lines(pending: bytearray, chunk: bytes) -> list[bytes] | None:
    """The lines that ``chunk`` completes, without their newlines; ``pending`` keeps the rest
    between calls. None: a line is over ``MOST_LINE``.
    """
    pending += chunk
    if b"\n" not in chunk:
        return None if len(pending) > MOST_LINE else []
    *lines, rest = bytes(pending).split(b"\n")
    pending[:] = rest
    if len(rest) > MOST_LINE or any(len(line) > MOST_LINE for line in lines):
        return None
    return lines


class Given:
    """What was already given, as far as joining needs it."""

    def __init__(self) -> None:
        self._tail = ""
        self._length = 0
        self._lines = 0
        self._partial = 0

    def add(self, text: str) -> None:
        self._length += len(text)
        self._tail = (self._tail + text)[-_KEPT:]
        last = text.rfind("\n")
        if last < 0:
            self._partial += len(text)
            return
        self._partial = len(text) - last - 1
        self._lines += text.count("\n")

    @property
    def nothing(self) -> bool:
        return self._length == 0

    def rest(self, stored: str, truncated: bool) -> str:
        """What of the stored copy comes after what was given.

        Uncut, it is the whole output with secrets masked, so lines are counted: masking
        changes none. Cut, the place is found by matching text, or ``SEAM`` says it cannot.
        """
        if self.nothing:
            return stored
        if not truncated:
            at = 0
            for _ in range(self._lines):
                following = stored.find("\n", at)
                if following < 0:
                    return SEAM + stored
                at = following + 1
            return stored[at + self._partial :]
        rest = _following(self._tail, stored)
        return SEAM + stored if rest is None else rest
