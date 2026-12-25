"""The file that remembers a node key: the same file, name and bytes as TypeScript's.

It is written whole or not at all, readable by its owner only, and no link is ever followed. Local
file calls, the same for both clients. The decisions are in ``node_key``.
"""

from __future__ import annotations

import contextlib
import os
import stat
import sys
import uuid
from pathlib import Path

from beyond_sdk._sealing.node_key import Pin, check_pin_owner, parse_pin, pin_content, untrusted_pin

_NO_FOLLOW: int = getattr(os, "O_NOFOLLOW", 0)
#: So that a pipe standing where the file belongs cannot hang the call.
_NO_WAIT: int = getattr(os, "O_NONBLOCK", 0)


def home_directory() -> str | None:
    """The user's home, or None when there is none to keep a file in."""
    if os.environ.get("HOME") == "":
        return None
    expanded = os.path.expanduser("~")  # noqa: PTH111
    path = Path(expanded)
    if not path.is_absolute():
        return None
    # A home that is not a directory, such as ``/dev/null``, is no home.
    with contextlib.suppress(OSError):
        if not stat.S_ISDIR(path.stat().st_mode):
            return None
    return expanded


def _user() -> int | None:
    if sys.platform == "win32":
        return None
    return os.getuid()


def read_pin(path: str) -> Pin | None:
    """What the file holds, or None when there is no such file.

    Anything else that keeps it from being read or trusted is an error, never "nothing".

    Returns:
        The pin, or ``None``.
    """
    try:
        descriptor = os.open(path, os.O_RDONLY | _NO_FOLLOW | _NO_WAIT)
    except FileNotFoundError:
        return None
    except OSError as error:
        raise untrusted_pin(path, "cannot be read") from error
    try:
        with os.fdopen(descriptor, "rb") as file:
            facts = os.fstat(file.fileno())
            if not stat.S_ISREG(facts.st_mode):
                raise untrusted_pin(path, "cannot be read")
            content = file.read()
    except OSError as error:
        raise untrusted_pin(path, "cannot be read") from error
    check_pin_owner(path, facts.st_mode, facts.st_uid, _user())
    return parse_pin(path, content)


def _create(path: str, content: bytes) -> None:
    """A new file for its owner only. ``FileExistsError`` when anything is there."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NO_FOLLOW
    with os.fdopen(os.open(path, flags, 0o600), "wb") as file:
        file.write(content)


def _make_private_folders(folder: Path) -> None:
    if folder.is_dir():
        return
    _make_private_folders(folder.parent)
    folder.mkdir(mode=0o700, exist_ok=True)


def write_pin(path: str, pin: Pin, *, replace: bool) -> Pin | None:
    """Saves a pin, appearing whole or not at all.

    Returns what the file holds afterwards: another process may have been first. None: not saved.

    Returns:
        The pin the file holds, or ``None``.
    """
    draft = f"{path}.{uuid.uuid4()}"
    content = pin_content(pin)
    try:
        _make_private_folders(Path(path).parent)
        _create(draft, content)
        if replace:
            Path(draft).replace(path)
        else:
            try:
                os.link(draft, path)
            except FileExistsError:
                raise
            except OSError:
                # A file system without hard links still refuses a second creation.
                _create(path, content)
    except FileExistsError as error:
        theirs = read_pin(path)
        if theirs is None:
            raise untrusted_pin(path, "could not be saved, yet something is there") from error
        return theirs
    except OSError:
        return None
    else:
        return pin
    finally:
        with contextlib.suppress(OSError):
            Path(draft).unlink()
