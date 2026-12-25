"""Volumes: make one, find them, name them, delete them."""

from __future__ import annotations

from datetime import datetime
from typing import Self

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default_client import AsyncClientBound
from beyond_sdk._async.delete_when_free import delete_when_free, volume_still_held
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._deadline import Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.pages import Page, following
from beyond_sdk._models.times import moment


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.volumes_delete(id), deadline=deadline)

    await delete_when_free(send, volume_still_held(core))


class AsyncVolume(AsyncClientBound, SDKHandle):
    """A disk that outlives the sandboxes that mount it.

    One sandbox has a volume at a time, until that sandbox's delete has finished. Deleting a sandbox
    keeps its named volumes. A fork, and a sandbox made from a snapshot, get copies of their own
    that have no name: a copy is deleted with its sandbox unless you name it with ``update()``. A
    volume is billed for what it stores until you delete it.

    A new volume belongs to root, as commands do. For a program that runs as another user, ``chown``
    its folder once: the volume and its copies keep that. The properties are as last read.
    """

    _core: AsyncCore
    _wire: operations.Volume

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: operations.Volume) -> Self:
        volume = cls.__new__(cls)
        volume._core = core
        volume._wire = wire
        return volume

    @property
    def id(self) -> str:
        """The volume's ID."""
        return self._wire.id

    @property
    def app_id(self) -> str:
        """The project it is in. Only that project's sandboxes can mount it.

        Deleting the project deletes the volume.
        """
        return self._wire.app_id

    @property
    def name(self) -> str | None:
        """Its name, or ``None`` for a copy that nobody has named.

        Such a copy is deleted with its sandbox.
        """
        return self._wire.name

    @property
    def shared(self) -> bool:
        """Whether many sandboxes can mount it at once. Today always ``False``."""
        return self._wire.shared

    @property
    def size_bytes(self) -> int:
        """The bytes it stores, which it is billed for, as last measured.

        It is 0 before the first mount. New writes count once they are saved outside the sandbox. An
        empty volume already holds a little, its own file system. Deleting files does not lower it.
        """
        return self._wire.size_bytes

    @property
    def in_use(self) -> bool:
        """Whether a sandbox has it."""
        return self._wire.in_use

    @property
    def source_volume_id(self) -> str | None:
        """The volume this is a copy of, or ``None`` if it is not a copy or that one is gone."""
        return self._wire.source_volume_id

    @property
    def created_at(self) -> datetime:
        """When it was made."""
        return moment(self._wire.created_at)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, name={self.name!r}, "
            f"size_bytes={self.size_bytes}, in_use={self.in_use})"
        )

    async def update(self, *, name: str) -> None:
        """Name or rename the volume, mounted or not. Its ID and files stay.

        Naming a copy keeps it when its sandbox is deleted.

        Args:
            name: The new name, unique in the project.

        Raises:
            ConflictError: Another volume of the project has the name; ``volume_id`` names it.
            PlanLimitError: Naming a copy would pass your plan's volume limits.
        """
        body = operations.VolumesUpdateBody(name=name)
        self._wire = await self._core.http.send(operations.volumes_update(self.id, body))

    async def delete(self) -> None:
        """Delete the volume and its files for good.

        Copies of it stay. A volume that is gone is not an error. If the sandbox that has it is
        being deleted, this waits for that, for at most 60 seconds.

        Raises:
            VolumeInUseError: A sandbox that stays has it.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def create(cls, *, name: str, app_id: str | None = None) -> Self:
        """Get the project's volume of this name, making it if there is none.

        It is safe to repeat. ``Sandbox.create`` with ``volumes=[{"name": ..., "path": ...}]`` makes
        it too: call this only to have the volume before a sandbox. A volume has no size to choose.

        Args:
            name: The volume's name, unique in the project.
            app_id: The project. Left out, the workspace's default project.

        Returns:
            The volume.

        Raises:
            PlanLimitError: Your plan allows no more volumes.

        Example:
            ```python
            volume = await AsyncVolume.create(name="cache")
            mounts: list[VolumeMount] = [{"volume_id": volume.id, "path": "/cache"}]
            async with AsyncSandbox.create(volumes=mounts) as sandbox:
                print(sandbox.id)
            ```
        """
        core = cls._client()
        body = operations.VolumesCreateBody(name=name, app_id=app_id)
        return cls._from_sdk(core, await core.http.send(operations.volumes_create(body)))

    @classmethod
    async def get(cls, id: str) -> Self:
        """Read a volume by its ID.

        Args:
            id: The volume's ID.

        Returns:
            The volume.

        Raises:
            NotFoundError: There is no such volume.
        """
        core = cls._client()
        return cls._from_sdk(core, await core.http.send(operations.volumes_get(id)))

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Delete a volume by its ID, without reading it first.

        It does what ``volume.delete()`` does. A volume that is gone is not an error. If the sandbox
        that has it is being deleted, this waits for that, for at most 60 seconds.

        Args:
            id: The volume's ID.

        Raises:
            VolumeInUseError: A sandbox that stays has it.
        """
        await _delete(cls._client(), id)

    @classmethod
    def list(cls, *, name: str | None = None, app_id: str | None = None) -> AsyncPager[AsyncVolume]:
        """List volumes, newest first, copies that nobody has named among them.

        Args:
            name: Only volumes of exactly this name; projects may repeat names. Left out, any.
            app_id: Only this project's. Left out, every project's.

        Returns:
            A pager over the volumes.
        """
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncVolume]:
            answer = await core.http.send(
                operations.volumes_list(name=name, app_id=app_id, after=after, limit=limit)
            )
            return Page(
                tuple(AsyncVolume._from_sdk(core, item) for item in answer.data),
                following(answer),
            )

        return paged(load)
