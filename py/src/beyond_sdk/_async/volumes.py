"""Volumes: make one, find them, name them, delete them."""

from __future__ import annotations

from datetime import datetime
from typing import Self

from .._generated import platform as operations
from .._made import SdkMade
from .._pages import Page
from .._time import moment
from .._waiting import Deadline
from .core import AsyncCore
from .default import AsyncBound
from .held import delete_when_free, volume_stays
from .pager import AsyncPager, paged


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.volumes_delete(id), deadline=deadline)

    await delete_when_free(send, volume_stays(core))


class AsyncVolume(AsyncBound, SdkMade):
    """A disk that outlives the sandboxes that mount it.

    One sandbox has a volume at a time, until that sandbox's delete has finished. Deleting a
    sandbox keeps its named volumes. A fork, and a sandbox made from a snapshot, get copies of
    their own that have no name: a copy is deleted with its sandbox unless you name it with
    ``update()``. A volume is billed for what it stores until you delete it.

    A new volume belongs to root, as commands do. For a program that runs as another user,
    ``chown`` its folder once: the volume and its copies keep that. The fields are as last read.
    """

    _core: AsyncCore
    _wire: operations.Volume

    @classmethod
    def __from_sdk__(cls, core: AsyncCore, found: operations.Volume) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._wire = found
        return made

    @property
    def id(self) -> str:
        return self._wire.id

    @property
    def app_id(self) -> str:
        """Only this app's sandboxes can mount it."""
        return self._wire.app_id

    @property
    def name(self) -> str | None:
        """``None``: a copy that nobody has named. It is deleted with its sandbox."""
        return self._wire.name

    @property
    def shared(self) -> bool:
        """Whether many sandboxes can mount it at once. Today always ``False``."""
        return self._wire.shared

    @property
    def size_bytes(self) -> int:
        """What it stores, as last measured; 0 before its first mount. New writes count once
        they are saved outside the sandbox. An empty volume holds about 82 MiB, its own file
        system. Deleting files does not lower it.
        """
        return self._wire.size_bytes

    @property
    def in_use(self) -> bool:
        return self._wire.in_use

    @property
    def source_volume_id(self) -> str | None:
        """The volume this is a copy of. ``None``: not a copy, or that one is gone."""
        return self._wire.source_volume_id

    @property
    def created_at(self) -> datetime:
        return moment(self._wire.created_at)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, name={self.name!r}, "
            f"size_bytes={self.size_bytes}, in_use={self.in_use})"
        )

    async def update(self, *, name: str) -> None:
        """Name or rename it, mounted or not: the ID and files stay. Naming a copy keeps it when
        its sandbox is deleted. A name another volume of the app has raises ``conflict`` with that
        one's ``volume_id``.
        """
        body = operations.VolumesUpdateBody(name=name)
        self._wire = await self._core.http.send(operations.volumes_update(self.id, body))

    async def delete(self) -> None:
        """Delete it and its files for good. Copies of it stay. Deleting a gone volume is not an
        error. While a sandbox has it, it raises ``volume_in_use``. When that sandbox is being
        deleted, this waits for it, for at most 60 seconds, so deleting one and then the other
        works.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def create(cls, *, name: str, app_id: str | None = None) -> Self:
        """The app's volume of this name, made if there is none, so it is safe to repeat. A mount
        by name does the same: call this only to have the volume before a sandbox.
        """
        core = cls._client()
        body = operations.VolumesCreateBody(name=name, app_id=app_id)
        return cls.__from_sdk__(core, await core.http.send(operations.volumes_create(body)))

    @classmethod
    async def get(cls, id: str) -> Self:
        core = cls._client()
        return cls.__from_sdk__(core, await core.http.send(operations.volumes_get(id)))

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Deletes a volume without reading it first, as ``volume.delete()`` does.

        Safe to repeat: one already gone is fine. Sandboxes that are being deleted and still hold it are
        waited for, for at most 60 seconds.

        Args:
            id: The volume's ID.

        Raises:
            VolumeInUseError: A sandbox that stays has it.
        """
        await _delete(cls._client(), id)

    @classmethod
    def list(cls, *, name: str | None = None, app_id: str | None = None) -> AsyncPager[AsyncVolume]:
        """Volumes, newest first, copies that nobody named among them. Names repeat across apps."""
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncVolume]:
            found = await core.http.send(
                operations.volumes_list(name=name, app_id=app_id, after=after, limit=limit)
            )
            return Page(
                tuple(AsyncVolume.__from_sdk__(core, item) for item in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)
