"""``sandbox.files``: the engine's file calls, with our names, checked arguments and errors."""

from __future__ import annotations

import contextlib
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import AbstractAsyncContextManager
from functools import partial
from typing import Literal, Self, overload

import beyond_execd as execd
from beyond_execd import AsyncWriteData

from beyond_sdk._async.guest import AsyncGuest, AsyncTranslated
from beyond_sdk._engine_errors import change_error, is_missing
from beyond_sdk._handle import SDKHandle
from beyond_sdk._io_async import run_blocking
from beyond_sdk._models.files import (
    FileListing,
    FileStat,
    SearchFilesResult,
    TaggedFileStat,
    check_count,
    check_path,
    check_write,
    file_listing,
    file_stat,
    most_held,
    search_result,
    tagged_file_stat,
)
from beyond_sdk.errors import OutcomeUnknownError, OutputTooLargeError

#: A file over this is decoded off the event loop.
_LARGE = 1024 * 1024


@contextlib.asynccontextmanager
async def opened(
    guest: AsyncGuest, path: str, offset: int, length: int | None
) -> AsyncGenerator[AsyncIterator[bytes], None]:
    """The file's chunks, for the block."""
    async with (
        guest.translating(),
        guest.engine.files.open(path, offset=offset, length=length) as source,
    ):
        yield AsyncTranslated(source, guest)


class AsyncFiles(SDKHandle):
    """The sandbox's files, as ``sandbox.files``.

    A relative path starts at the sandbox's working directory. A write replaces a file in one step
    and makes missing folders. A server failure can lose one that was answered, even hours before:
    a snapshot or a download keeps it. Paths show up in logs, so keep secrets out of them.
    """

    _guest: AsyncGuest

    @classmethod
    def _from_sdk(cls, guest: AsyncGuest) -> Self:
        made = cls.__new__(cls)
        made._guest = guest
        return made

    async def read(
        self,
        path: str,
        *,
        offset: int | None = None,
        length: int | None = None,
        max_bytes: int | None = None,
    ) -> str:
        """Read a file as UTF-8 text. Bytes that are not become U+FFFD: see ``read_bytes``.

        Args:
            path: The file.
            offset: The byte to start at. Left out, the start.
            length: The most bytes from ``offset``. Left out, to the end.
            max_bytes: The most bytes to hold. Left out, 64 MiB, or ``length`` for a part.

        Returns:
            The text, with a byte order mark if the file has one.

        Raises:
            NotFoundError: Nothing is at ``path``.
            IsDirectoryError: ``path`` is a folder.
            OutputTooLargeError: It is more than ``max_bytes``: use ``open``.

        Example:
            ```python
            config = await sandbox.files.read("/workspace/config.json")
            ```
        """
        data = await self.read_bytes(path, offset=offset, length=length, max_bytes=max_bytes)
        if len(data) > _LARGE:
            return await run_blocking(partial(data.decode, "utf-8", "replace"))
        return data.decode("utf-8", "replace")

    async def read_bytes(
        self,
        path: str,
        *,
        offset: int | None = None,
        length: int | None = None,
        max_bytes: int | None = None,
    ) -> bytes:
        """Read a file's exact bytes, in one request and so of one version of it.

        A symlink is followed. A folder, a pipe or a device is refused.

        Args:
            path: The file.
            offset: The byte to start at. Left out, the start.
            length: The most bytes from ``offset``. Left out, to the end.
            max_bytes: The most bytes to hold, counted as they arrive. Left out, 64 MiB, or
                ``length`` for a part.

        Returns:
            The bytes. They are empty for an ``offset`` past the end.

        Raises:
            NotFoundError: Nothing is at ``path``.
            IsDirectoryError: ``path`` is a folder.
            OutputTooLargeError: It is more than ``max_bytes``: use ``open``.

        Example:
            ```python
            header = await sandbox.files.read_bytes("/workspace/dump.bin", length=1024)
            ```
        """
        check_path("path", path)
        check_count("offset", offset)
        most = most_held(max_bytes, length)
        async with self._guest.translating():
            try:
                return await self._guest.engine.files.read_bytes(
                    path, offset=offset or 0, length=length, max_bytes=most
                )
            except execd.TooLargeError as error:
                msg = f"{path} is more than the {most} bytes this read holds."
                too_large = OutputTooLargeError(msg)
                too_large.hint = (
                    "Read it in parts with offset and length, or pass it on with files.open(). "
                    "max_bytes raises the cap."
                )
                raise too_large from error

    def open(
        self, path: str, *, offset: int | None = None, length: int | None = None
    ) -> AbstractAsyncContextManager[AsyncIterator[bytes]]:
        """Read a file in chunks as they arrive: nothing holds the whole of it.

        Args:
            path: The file.
            offset: The byte to start at. Left out, the start.
            length: The most bytes from ``offset``. Left out, to the end.

        Returns:
            A context manager that gives the chunks. Leaving its block stops the read.

        Raises:
            NotFoundError: Nothing is at ``path``.
            IsDirectoryError: ``path`` is a folder.
            TransportError: The file was cut short on the way.

        Example:
            ```python
            async with sandbox.files.open("/var/log/big.log") as chunks:
                async for chunk in chunks:
                    out.write(chunk)
            ```
        """
        check_path("path", path)
        check_count("offset", offset)
        check_count("length", length)
        return opened(self._guest, path, offset or 0, length)

    @overload
    async def write(
        self, path: str, data: AsyncWriteData, *, if_unchanged: str | None = None
    ) -> TaggedFileStat: ...

    @overload
    async def write(
        self, path: str, data: AsyncWriteData, *, create_only: bool
    ) -> TaggedFileStat: ...

    async def write(
        self,
        path: str,
        data: AsyncWriteData,
        *,
        if_unchanged: str | None = None,
        create_only: bool = False,
    ) -> TaggedFileStat:
        """Replace a file's whole content, in one step, making missing folders.

        A file or an iterable of bytes is sent as it is read, never held whole and never sent again.
        If reading it fails, its own error is raised and the file is as it was.

        Args:
            path: The file.
            data: Text (sent as UTF-8), bytes, a binary file, or an iterable of bytes.
            if_unchanged: Write only if the file's ``etag`` is still this one. Left out, whatever
                is there. Not with ``create_only``.
            create_only: Write only if nothing is there. Left out, replace what is.

        Returns:
            What is there now, with its new ``etag``.

        Raises:
            PreconditionFailedError: ``if_unchanged`` or ``create_only`` did not hold: nothing was
                written.
            OutcomeUnknownError: No answer came: it may or may not have been written. It is
                ``retryable`` when writing the same again ends the same way.

        Example:
            ```python
            before = await sandbox.files.stat("notes.txt", etag=True)
            if before is not None:
                await sandbox.files.write("notes.txt", "new", if_unchanged=before.etag)
            ```
        """
        check_path("path", path)
        check_write(if_unchanged, create_only)
        streamed = not isinstance(data, str | bytes | bytearray | memoryview)
        repeatable = not streamed and if_unchanged is None and not create_only
        try:
            found = await self._guest.engine.files.write(
                path, data, if_match=if_unchanged, create_only=create_only
            )
        except execd.ExecdError as error:
            hint = (
                "Write it again: the result is the same."
                if repeatable
                else "Read the file before writing again."
            )
            made = change_error(error, self._guest.error_context(), f"the write to {path}", hint)
            if repeatable and isinstance(made, OutcomeUnknownError):
                made.retryable = True
            raise made from error
        finally:
            data = b""  # its content is not for a traceback's locals
        return tagged_file_stat(found)

    @overload
    async def stat(self, path: str, *, etag: Literal[True]) -> TaggedFileStat | None: ...

    @overload
    async def stat(self, path: str, *, etag: bool = False) -> FileStat | None: ...

    async def stat(self, path: str, *, etag: bool = False) -> FileStat | None:
        """Say what is at a path.

        Args:
            path: The path.
            etag: Add the ``etag``, a hash of the whole file, so the call takes longer the bigger
                the file is. Left out, none.

        Returns:
            What is there, or ``None`` when nothing is.
        """
        check_path("path", path)
        async with self._guest.translating():
            found = await self._guest.engine.files.stat(path, etag=etag)
        if found is None:
            return None
        return tagged_file_stat(found) if etag and found.etag is not None else file_stat(found)

    async def list(
        self,
        path: str,
        *,
        glob: str | None = None,
        depth: int | None = None,
        limit: int | None = None,
        ignore: bool = False,
    ) -> FileListing:
        """List a folder, hidden entries included.

        The list may not be all there is: see ``truncated`` and ``skipped_unreadable``.

        Args:
            path: The folder.
            glob: Keep the entries that match. Left out, all of them.
            depth: How many levels down to go. Left out, the sandbox's default.
            limit: The most entries to give. Left out, the sandbox's default.
            ignore: Leave out what ``.gitignore`` names, and ``.git``. Left out, they are listed.

        Returns:
            The entries, each with a path to pass back to ``read``.

        Raises:
            NotFoundError: Nothing is at ``path``.
            PathNotADirectoryError: ``path`` is a file.

        Example:
            ```python
            for entry in await sandbox.files.list("/workspace", glob="*.py", depth=3):
                print(entry.path)
            ```
        """
        check_path("path", path)
        check_count("depth", depth)
        async with self._guest.translating():
            found = await self._guest.engine.files.list(
                path, glob=glob, depth=depth, limit=limit, ignore=ignore
            )
        return file_listing(found, path, ignore=ignore)

    async def search(
        self,
        query: str,
        *,
        path: str,
        literal: bool = False,
        ignore_case: bool = False,
        glob: str | None = None,
        before: int | None = None,
        after: int | None = None,
        limit: int | None = None,
        ignore: bool = True,
    ) -> SearchFilesResult:
        """Search the contents of files. Binary files are skipped.

        Args:
            query: A regular expression.
            path: The file or folder to search.
            literal: ``query`` is plain text. Left out, a regular expression.
            ignore_case: Match either case. Left out, case counts.
            glob: Search the files that match. Left out, all of them.
            before: Lines of context before each match. Left out, none.
            after: Lines of context after each match. Left out, none.
            limit: The most matches to give. Left out, the sandbox's default.
            ignore: Skip what ``.gitignore`` names, and ``.git``. Left out, they are skipped.

        Returns:
            The matching lines, each with a path to pass back to ``read``.

        Raises:
            InvalidQueryError: The query or glob cannot be read.
            NotFoundError: Nothing is at ``path``.

        Example:
            ```python
            found = await sandbox.files.search("TODO", path="/workspace", literal=True)
            for match in found.matches:
                print(match.path, match.line, match.text)
            ```
        """
        check_path("query", query)
        check_path("path", path)
        async with self._guest.translating():
            found = await self._guest.engine.files.search(
                query,
                path=path,
                literal=literal,
                ignore_case=ignore_case,
                glob=glob,
                before=before,
                after=after,
                limit=limit,
                ignore=ignore,
            )
        # A searched file is answered as it was given. A folder can hold an entry of its own name,
        # so then it is asked.
        is_file = any(each.path == path for each in found.matches)
        if is_file:
            what = await self.stat(path)
            is_file = what is None or what.kind != "directory"
        return search_result(found, None if is_file else path, ignore=ignore)

    async def delete(self, path: str, *, recursive: bool = False) -> None:
        """Delete a file, a link or a folder. A missing path is not an error.

        Args:
            path: What to delete. A link goes, never what it points at.
            recursive: Delete a folder with all it holds. Left out, only an empty one.

        Raises:
            DirectoryNotEmptyError: The folder holds something, and ``recursive`` is not set.
            OutcomeUnknownError: No answer came: it may or may not have been deleted. Deleting it
                again is safe.

        Example:
            ```python
            await sandbox.files.delete("/workspace/build", recursive=True)
            ```
        """
        check_path("path", path)
        try:
            await self._guest.engine.files.delete(path, recursive=recursive)
        except execd.ExecdError as error:
            if is_missing(error, path):
                return
            context = self._guest.error_context()
            made = change_error(
                error,
                context,
                f"the delete of {path}",
                "Delete it again: a path already gone is success.",
            )
            if isinstance(made, OutcomeUnknownError):
                made.retryable = True
            raise made from error
