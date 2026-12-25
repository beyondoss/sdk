"""The live output of a build, and how it goes on from the stored copy. No I/O."""

from __future__ import annotations

import re


class BeyondOutputWarning(UserWarning):
    """A build's output could not be read to its end. The build itself goes on."""


#: Says, in the output itself, that it may repeat or miss lines.
GAP_NOTICE = (
    "\n[beyond: the live output ended here; the stored copy follows and may repeat or miss lines]\n"
)

#: The most one line of the builder's live output may be: far above what one frame holds.
MAX_LINE = 1024 * 1024

#: Enough of what was given to find its place in the stored copy.
_KEPT = 128 * 1024
#: The copy's first line, itself cut anywhere, and the next that says anything.
_PROOF = re.compile(r"[^\n]*\n+[^\n]+\n")


def _overlap(seen: str, stored: str) -> int:
    """How long the longest end of ``given`` is that ``stored`` starts with.

    One pass over each (Knuth, Morris and Pratt): comparing at every place it could start takes
    seconds for output that repeats one line.

    Returns:
        Its length.
    """
    # At ``i``: the longest start of ``stored`` that also ends at ``i``, but is shorter.
    back = [0] * len(stored)

    def grow(length: int, char: str) -> int:
        while length > 0 and (length == len(stored) or stored[length] != char):
            length = back[length - 1]
        return length + 1 if stored[length] == char else 0

    for i in range(1, len(stored)):
        back[i] = grow(back[i - 1], stored[i])
    length = 0
    for char in seen:
        length = grow(length, char)
    return length


def _following(seen: str, stored: str) -> str | None:
    """What follows the longest end of ``given`` that the cut copy starts with."""
    proof = _PROOF.match(stored)
    if proof is None:
        return None
    length = _overlap(seen, stored)
    return None if length < len(proof[0]) else stored[length:]


def split_lines(pending: bytearray, chunk: bytes) -> list[bytes] | None:
    """The lines that ``chunk`` completes, without their newlines.

    ``pending`` keeps the rest between calls. ``None`` means that a line is over ``MAX_LINE``.

    Returns:
        The whole lines, or ``None``.
    """
    pending += chunk
    if b"\n" not in chunk:
        return None if len(pending) > MAX_LINE else []
    *lines, rest = bytes(pending).split(b"\n")
    pending[:] = rest
    if len(rest) > MAX_LINE or any(len(line) > MAX_LINE for line in lines):
        return None
    return lines


class SeenOutput:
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

    def unseen(self, stored: str, *, truncated: bool) -> str:
        """What of the stored copy comes after what was given.

        Uncut, it is the whole output with secrets masked, so lines are counted: masking
        changes none. Cut, the place is found by matching text, or ``GAP_NOTICE`` says it cannot.

        Returns:
            The text not given yet.
        """
        if self.nothing:
            return stored
        if not truncated:
            at = 0
            for _ in range(self._lines):
                following = stored.find("\n", at)
                if following < 0:
                    return GAP_NOTICE + stored
                at = following + 1
            return stored[at + self._partial :]
        rest = _following(self._tail, stored)
        return GAP_NOTICE + stored if rest is None else rest
