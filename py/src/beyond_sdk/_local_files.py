"""This machine's side of a download: what arrives is made out of sight, then moved into place.

A new folder or a file appears whole or not at all (see ``StagedFolder``). It blocks: the async
client runs it in a thread.
"""

from __future__ import annotations

import errno
import os
import shutil
import stat
import uuid
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from beyond_sdk.errors import (
    BeyondError,
    IoError,
    IsDirectoryError,
    NotFoundError,
    PathNotADirectoryError,
    PermissionDeniedError,
)

_BY_ERRNO: dict[int, type[BeyondError]] = {
    errno.ENOENT: NotFoundError,
    errno.EACCES: PermissionDeniedError,
    errno.EPERM: PermissionDeniedError,
    errno.ENOTDIR: PathNotADirectoryError,
    errno.EEXIST: PathNotADirectoryError,
    errno.EISDIR: IsDirectoryError,
}


def check_here(path: str) -> str:
    return (
        f"Check {path} on this machine: that it is there, is the right kind, and that this program "
        "may use it."
    )


def local_error(error: OSError, path: str, *, staged: str | None = None) -> BeyondError:
    """A failure of this machine's filesystem, to be raised ``from`` ``error``.

    ``staged`` is where a copy was being made: the caller knows it as ``path``.

    Returns:
        The error to raise.
    """
    message = str(error)
    where = path if error.filename is None else os.fsdecode(error.filename)
    if staged is not None:
        message = message.replace(staged, path)
        where = where.replace(staged, path)
    made = _BY_ERRNO.get(error.errno or 0, IoError)(message)
    made.hint = check_here(where)
    return made


def file_target(local: str, name: str) -> str:
    """Where a file goes: into ``local`` when that is a folder, else at ``local``."""
    if local.endswith(("/", os.sep)) or Path(local).is_dir():
        return os.path.join(local, name)
    return local


def _staging_name(folder: str) -> str:
    return os.path.join(folder, f".download-{uuid.uuid4()}")


@dataclass
class StagedFile:
    """One file, written beside its place and then moved there.

    A cut copy leaves nothing, and a link standing there is replaced, not written through. Only the
    bytes and the mode are the sandbox's to say, never a name.
    """

    target: str
    path: str = field(init=False)
    _fd: int | None = field(init=False, default=None)

    def __post_init__(self) -> None:
        self.path = _staging_name(os.path.dirname(os.path.abspath(self.target)))

    def open(self) -> None:
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
        self._fd = os.open(self.path, flags, 0o600)

    def write(self, data: bytes) -> None:
        view = memoryview(data)
        while view and self._fd is not None:
            view = view[os.write(self._fd, view) :]

    def finish(self, mode: int, modified_at: datetime) -> None:
        self._close()
        os.chmod(self.path, mode & 0o777)
        at = modified_at.timestamp()
        os.utime(self.path, (at, at))
        os.replace(self.path, self.target)

    def discard(self) -> None:
        """Remove what did not reach its place. Safe after ``finish``."""
        with suppress(OSError):
            self._close()
        with suppress(OSError):
            os.unlink(self.path)

    def _close(self) -> None:
        fd, self._fd = self._fd, None
        if fd is not None:
            os.close(fd)


@dataclass(frozen=True, slots=True)
class _Move:
    source: bytes
    to: bytes
    #: The mode of a folder: it must be writable while it is moved.
    folder_mode: int | None
    #: A file or link stands at ``to``, where a folder cannot be renamed onto it.
    replaces: bool


@dataclass(frozen=True, slots=True)
class _Merged:
    """A folder in both places, given what arrived's mode and time once filled."""

    path: bytes
    mode: int
    modified_ns: int


@dataclass(slots=True)
class _Plan:
    device: int
    moves: list[_Move] = field(default_factory=list[_Move])
    merged: list[_Merged] = field(default_factory=list[_Merged])


def _lstat(path: bytes) -> os.stat_result | None:
    try:
        return os.lstat(path)
    except FileNotFoundError:
        return None


def _look(source_folder: bytes, into: bytes, plan: _Plan) -> None:
    """Plans the merge of one folder into another. All is looked at before any of it moves."""
    for name in os.listdir(source_folder):
        source = os.path.join(source_folder, name)
        to = os.path.join(into, name)
        arriving = os.lstat(source)
        there = _lstat(to)
        mode = stat.S_IMODE(arriving.st_mode) & 0o777
        is_folder = stat.S_ISDIR(arriving.st_mode)
        if there is not None and stat.S_ISDIR(there.st_mode):
            if not is_folder:
                error = IsDirectoryError(
                    f"{os.fsdecode(to)} is a folder, and a file or link is to land there. Nothing "
                    "was changed."
                )
                error.hint = "Move that folder away on this machine, or download somewhere else."
                raise error
            plan.merged.append(_Merged(to, mode, arriving.st_mtime_ns))
            # Opened so that what is in it can be moved out.
            os.chmod(source, mode | 0o700)
            _look(source, to, plan)
            continue
        if not os.access(into, os.W_OK | os.X_OK):
            raise PermissionError(errno.EACCES, "Permission denied", os.fsdecode(into))
        if os.lstat(into).st_dev != plan.device:
            error_ = IoError(
                f"{os.fsdecode(into)} is on another filesystem, so nothing can be moved into it. "
                "Nothing was changed."
            )
            error_.hint = "Download that folder of the sandbox straight into it."
            raise error_
        plan.moves.append(_Move(source, to, mode if is_folder else None, there is not None))


def _merge(staged: str, target: str) -> None:
    plan = _Plan(os.lstat(staged).st_dev)
    _look(os.fsencode(staged), os.fsencode(target), plan)
    for move in plan.moves:
        if move.folder_mode is None:
            os.replace(move.source, move.to)
            continue
        if move.replaces:
            os.unlink(move.to)
        os.chmod(move.source, move.folder_mode | 0o200)
        os.rename(move.source, move.to)
        os.chmod(move.to, move.folder_mode)
    # Deepest first: a parent's mode may close it.
    for folder in reversed(plan.merged):
        os.chmod(folder.path, folder.mode)
        os.utime(folder.path, ns=(folder.modified_ns, folder.modified_ns))


def _open_up(folder: str) -> None:
    os.chmod(folder, 0o700)
    with os.scandir(folder) as entries:
        for entry in entries:
            if entry.is_dir(follow_symlinks=False):
                _open_up(entry.path)


@dataclass
class StagedFolder:
    """A folder on its way into its place.

    A folder not there yet appears whole. Into one that is, each file appears whole and what else it
    holds stays. What would be refused is refused before anything moves.
    """

    target: str
    #: Where to put what is to arrive. Set by ``prepare``; nothing is there yet.
    path: str = ""
    _made: list[Path] = field(default_factory=list[Path])
    _committed: bool = False

    def prepare(self) -> None:
        target = Path(self.target)
        there = target.exists()
        if there and not target.is_dir():
            error = PathNotADirectoryError(f"{self.target} is not a folder.")
            error.hint = f"Check {self.target} on this machine: a folder is copied into a folder."
            raise error
        # Inside a folder that is there, which may be a mount or have a parent this program cannot
        # write. Else beside where it will be.
        parent = target if there else Path(os.path.abspath(self.target)).parent
        missing = parent
        while not missing.exists():
            self._made.append(missing)
            missing = missing.parent
        parent.mkdir(parents=True, exist_ok=True)
        self.path = _staging_name(str(parent))

    def commit(self) -> None:
        if Path(self.target).is_dir():
            _merge(self.path, self.target)
        else:
            os.rename(self.path, self.target)
        self._committed = True

    def discard(self) -> None:
        """Remove what did not reach its place. Safe after ``commit``."""
        if self.path and os.path.lexists(self.path):
            try:
                shutil.rmtree(self.path)
            except OSError:
                # A folder without write permission keeps what is in it.
                with suppress(OSError):
                    _open_up(self.path)
                # The first failure of the copy is the one to report.
                shutil.rmtree(self.path, ignore_errors=True)
        if not self._committed:
            for folder in self._made:
                try:
                    folder.rmdir()
                except OSError:
                    # Not empty: someone else put something there, and it stays.
                    break
