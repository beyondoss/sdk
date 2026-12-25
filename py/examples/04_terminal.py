"""Give someone a terminal. Run this from one (Linux or macOS)."""

import os
import shutil
import signal
import sys
import termios
import threading
import tty
from types import FrameType

from beyond_sdk import PtySize, Sandbox

if not sys.stdin.isatty():
    sys.exit("run this in a terminal")


def size() -> PtySize:
    columns, lines = shutil.get_terminal_size()
    return PtySize(cols=columns, rows=lines)


with Sandbox.create() as sandbox:
    term = sandbox.jobs.start(["bash"], pty=size())

    def on_resize(_signal: int, _frame: FrameType | None) -> None:
        now = size()
        term.resize(now.cols, now.rows)

    def keys() -> None:
        while data := os.read(sys.stdin.fileno(), 1024):
            term.stdin.write(data)

    saved = termios.tcgetattr(sys.stdin)
    signal.signal(signal.SIGWINCH, on_resize)
    tty.setraw(sys.stdin)
    try:
        threading.Thread(target=keys, daemon=True).start()
        # Ends when the shell does: type `exit`. If the viewer drops instead,
        # sandbox.jobs.resume(term.cursor) returns to the same screen.
        for chunk in term.output():
            os.write(sys.stdout.fileno(), chunk.data)
    finally:
        termios.tcsetattr(sys.stdin, termios.TCSADRAIN, saved)
