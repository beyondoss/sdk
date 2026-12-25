"""``upload`` and ``download`` of a sandbox: whole folders and single files."""

from __future__ import annotations

import os
import posixpath
import re
from collections.abc import Sequence
from functools import partial
from pathlib import Path

import beyond_execd as execd

from beyond_sdk._async.files import AsyncFiles, opened
from beyond_sdk._async.guest import AsyncGuest
from beyond_sdk._checks import reject
from beyond_sdk._io_async import run_blocking
from beyond_sdk._local_files import StagedFile, StagedFolder, file_target, local_error
from beyond_sdk._models.files import FileStat, check_path
from beyond_sdk.errors import BeyondError, IoError, NotFoundError

#: The engine's words for an entry it will not make: a character or block device or a FIFO, by the
#: archive's type for each.
_SPECIAL = re.compile(r"^(.*): unsupported member type '[346]'$", re.DOTALL)


def _local_path(name: str, value: execd.LocalPath) -> str:
    path = os.fspath(value)  # TypeError for what is no path
    if not path:
        reject(f"{name} must be a path on this machine.")
    return path


async def upload(
    guest: AsyncGuest, sources: execd.LocalPath | Sequence[execd.LocalPath], remote_dir: str
) -> execd.Transfer:
    """Copies a folder's contents, or each path listed, into ``remote_dir``."""
    check_path("remote_dir", remote_dir)
    shown = "the sources"
    listed: str | list[str]
    if isinstance(sources, str | os.PathLike):
        one = _local_path("sources", sources)
        shown = one
        # A file is a list of one, as ``cp`` reads it. A folder stays its contents, and what is not
        # there is the engine's to say.
        listed = [one] if await run_blocking(Path(one).is_file) else one
    else:
        listed = [_local_path("Each source", source) for source in sources]
    try:
        async with guest.translating():
            return await guest.engine.upload(listed, to=remote_dir)
    except BeyondError:
        raise
    except OSError as error:
        raise local_error(error, shown) from error


async def download(guest: AsyncGuest, remote_path: str, local: execd.LocalPath) -> execd.Transfer:
    """Copies the file or folder at ``remote_path`` to ``local``."""
    check_path("remote_path", remote_path)
    path = _local_path("local", local)
    found = await AsyncFiles._from_sdk(guest).stat(remote_path)
    if found is None:
        error = NotFoundError(f"download {remote_path}: no such file or directory")
        error.hint = "Check the path in the sandbox: sandbox.files.stat() says what is there."
        raise error
    if found.kind == "file":
        return await _download_file(guest, remote_path, found, path)
    return await _download_folder(guest, remote_path, path)


async def _download_file(
    guest: AsyncGuest, remote_path: str, found: FileStat, local: str
) -> execd.Transfer:
    async with opened(guest, remote_path, 0, None) as chunks:
        # Read once before anything is made here.
        chunk = await anext(chunks, None)
        size = 0
        target = local
        staged: StagedFile | None = None
        try:
            target = await run_blocking(
                partial(file_target, local, posixpath.basename(remote_path))
            )
            staged = StagedFile(target)
            await run_blocking(staged.open)
            while chunk is not None:
                await run_blocking(partial(staged.write, chunk))
                size += len(chunk)
                chunk = await anext(chunks, None)
            await run_blocking(partial(staged.finish, found.mode, found.modified_at))
        except BeyondError:
            raise
        except OSError as error:
            raise local_error(error, target) from error
        finally:
            if staged is not None:
                await run_blocking(staged.discard)
    return execd.Transfer(files=1, dirs=0, links=0, bytes=size)


async def _download_folder(guest: AsyncGuest, remote_path: str, local: str) -> execd.Transfer:
    staged = StagedFolder(local)
    try:
        await run_blocking(staged.prepare)
        async with guest.translating():
            try:
                copied = await guest.engine.download(remote_path, to=staged.path)
            except execd.RemoteIOError as error:
                special = _SPECIAL.match(error.message)
                if special is None:
                    raise
                refused = IoError(
                    f"download {remote_path}: {special[1]} is a FIFO or a device, which cannot be "
                    "copied. Nothing was changed."
                )
                refused.hint = (
                    "Delete it in the sandbox, or pack the folder there with tar and download that "
                    "one file."
                )
                raise refused from error
        await run_blocking(staged.commit)
    except BeyondError:
        raise
    except OSError as error:
        raise local_error(error, local, staged=staged.path or None) from error
    finally:
        await run_blocking(staged.discard)
    return copied
