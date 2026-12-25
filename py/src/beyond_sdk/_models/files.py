"""What the calls on a sandbox's files answer, and the engine's answers as these. No I/O."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, TypeAlias

import beyond_execd as execd

from beyond_sdk._checks import reject
from beyond_sdk.errors import ProtocolError

#: The most ``read`` and ``read_bytes`` hold when not told otherwise.
MAX_READ_BYTES: Final = 64 * 1024 * 1024

FileKind: TypeAlias = Literal["file", "directory", "other", "unknown"]
"""What a path is."""


TruncationLimit: TypeAlias = Literal["limit", "scan", "unknown"]
"""Which limit cut a long answer: the one on entries, or the one on how much is looked at."""


@dataclass(frozen=True, slots=True, kw_only=True)
class FileStat:
    """What a path is. A symlink is described by its target.

    Attributes:
        path: The path that was asked for.
        kind: ``file``, ``directory``, ``other``, or ``unknown``.
        size: In bytes.
        mode: The permission bits, as ``os.stat`` gives them: ``0o644``.
        modified_at: When it was last changed.
        writable: Whether the sandbox's commands may write it.
        symlink: The link's text when the path itself is a symlink, else ``None``.
    """

    path: str
    kind: FileKind
    size: int
    mode: int
    modified_at: datetime
    writable: bool
    symlink: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class TaggedFileStat(FileStat):
    """A ``FileStat`` with the file's ETag: what ``write`` answers, and ``stat`` when asked.

    Attributes:
        etag: Changes on every write, even of the same bytes. Pass it to ``write`` as
            ``if_unchanged``.
    """

    etag: str


@dataclass(frozen=True, slots=True, kw_only=True)
class FileEntry:
    """One entry of a folder listing.

    Attributes:
        path: The folder that was listed, joined with the entry's name under it: pass it back to
            ``read`` as it is.
        kind: ``file``, ``directory``, ``other``, or ``unknown``.
        size: In bytes.
        symlink: The link's text when it is a symlink, else ``None``.
    """

    path: str
    kind: FileKind
    size: int
    symlink: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class FileListing:
    """A folder's entries, sorted by path. Iterate it, or take its ``len``.

    Attributes:
        entries: The entries.
        truncated_by: The limit that cut the list short, else ``None``.
        skipped_unreadable: Files and folders that could not be read, so may be missing.
        skipped_ignored: What ``.gitignore`` names, and ``.git``, was left out: you asked for
            ``ignore``.
    """

    entries: tuple[FileEntry, ...]
    truncated_by: TruncationLimit | None
    skipped_unreadable: int
    skipped_ignored: bool

    @property
    def truncated(self) -> bool:
        """Whether entries are missing because of a limit."""
        return self.truncated_by is not None

    def __iter__(self) -> Iterator[FileEntry]:
        return iter(self.entries)

    def __len__(self) -> int:
        return len(self.entries)


@dataclass(frozen=True, slots=True, kw_only=True)
class SearchLine:
    """A matching line, or a line of its context.

    Attributes:
        path: The folder that was searched joined with the file's path under it, or the file that
            was searched: pass it back to ``read`` as it is.
        line: The line's number, from 1.
        text: The line.
        is_match: ``False`` for a line of context.
    """

    path: str
    line: int
    text: str
    is_match: bool


@dataclass(frozen=True, slots=True, kw_only=True)
class SearchFilesResult:
    """The lines a search found, sorted by path and line.

    Attributes:
        matches: The lines.
        truncated_by: The limit that cut the search short, else ``None``.
        skipped_unreadable: Files and folders that could not be read, so were not searched.
        skipped_ignored: What ``.gitignore`` names, and ``.git``, was not searched. Pass
            ``ignore=False`` to search it.
    """

    matches: tuple[SearchLine, ...]
    truncated_by: TruncationLimit | None
    skipped_unreadable: int
    skipped_ignored: bool

    @property
    def truncated(self) -> bool:
        """Whether matches are missing because of a limit."""
        return self.truncated_by is not None


def check_path(name: str, value: object) -> None:
    if not isinstance(value, str) or not value:
        reject(f"{name} must be a path, as a non-empty string.")


def check_count(name: str, value: object) -> None:
    """A whole number, 0 or more, or left out."""
    if value is not None and not (
        isinstance(value, int) and not isinstance(value, bool) and value >= 0
    ):
        reject(f"{name} must be a whole number, 0 or more.")


def most_held(max_bytes: object, length: object) -> int:
    """The most bytes a whole read may hold: a part asks for its own length."""
    check_count("length", length)
    if max_bytes is not None and not (
        isinstance(max_bytes, int) and not isinstance(max_bytes, bool) and max_bytes > 0
    ):
        reject("max_bytes must be a whole number above 0.")
    asked = length if isinstance(length, int) else None
    if isinstance(max_bytes, int):
        return max_bytes if asked is None else min(max_bytes, asked)
    return MAX_READ_BYTES if asked is None else asked


def check_write(if_unchanged: object, create_only: object) -> None:
    if if_unchanged is not None and not isinstance(if_unchanged, str):
        reject("if_unchanged must be an etag, as a string.")
    if not isinstance(create_only, bool):
        reject("create_only must be True or False.")
    if if_unchanged is not None and create_only:
        reject("Give if_unchanged or create_only, not both.")


def under(folder: str, found: str) -> str:
    """``found``, under the folder that was asked for."""
    if folder in (".", "./"):
        return found
    return f"{folder.rstrip('/')}/{found}"


def file_stat(found: execd.FileStat) -> FileStat:
    return FileStat(
        path=found.path,
        kind=found.kind,
        size=found.size,
        mode=found.mode,
        modified_at=found.mtime,
        writable=found.writable,
        symlink=found.symlink,
    )


def tagged_file_stat(found: execd.FileStat) -> TaggedFileStat:
    if found.etag is None:
        msg = "The sandbox's answer is not as expected: a file came without its etag."
        raise ProtocolError(msg)
    return TaggedFileStat(
        path=found.path,
        kind=found.kind,
        size=found.size,
        mode=found.mode,
        modified_at=found.mtime,
        writable=found.writable,
        symlink=found.symlink,
        etag=found.etag,
    )


def file_listing(found: execd.Listing, folder: str, *, ignore: bool) -> FileListing:
    entries = tuple(
        FileEntry(
            path=under(folder, each.path), kind=each.kind, size=each.size, symlink=each.symlink
        )
        for each in found.entries
    )
    return FileListing(
        entries=entries,
        truncated_by=found.truncated_by,
        skipped_unreadable=found.skipped_unreadable,
        skipped_ignored=ignore,
    )


def search_result(
    found: execd.SearchResult, folder: str | None, *, ignore: bool
) -> SearchFilesResult:
    """``folder`` is what was searched when it is a folder, ``None`` when it is one file."""
    matches = tuple(
        SearchLine(
            path=each.path if folder is None else under(folder, each.path),
            line=each.line,
            text=each.text,
            is_match=each.is_match,
        )
        for each in found.matches
    )
    return SearchFilesResult(
        matches=matches,
        truncated_by=found.truncated_by,
        skipped_unreadable=found.skipped_unreadable,
        skipped_ignored=ignore,
    )
