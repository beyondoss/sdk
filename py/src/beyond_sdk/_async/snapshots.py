"""Snapshots: find them, name them, delete them."""

from __future__ import annotations

import builtins
from datetime import datetime
from functools import partial
from typing import Literal, Self, overload

from .._generated import platform as operations
from .._guards import Strings
from .._made import SdkMade
from .._options import check_filter
from .._pages import Page
from .._stored import (
    Order,
    SnapshotMode,
    SnapshotState,
    SnapshotStatus,
    snapshot_mode,
    snapshot_state,
    strings,
)
from .._time import Duration, moment
from .._waiting import FOREVER, Deadline, Known
from ..errors import SnapshotTaggedError, VersionConflictError
from .core import AsyncCore
from .default import AsyncBound
from .held import delete_when_free, snapshot_stays
from .pager import AsyncPager, paged
from .waiting import settle, with_deadline


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.snapshots_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, snapshot_stays(core, id))
    except SnapshotTaggedError as error:
        found = await core.http.send(operations.snapshots_get(id))
        error.tags = tuple(tag.name for tag in found.tags or ())
        raise


class AsyncSnapshot(AsyncBound, SdkMade):
    """A saved copy of a sandbox, billed until you delete it.

    Start from it with ``Sandbox.create(snapshot_id=...)``: the new sandbox has no ``env_vars``
    and no connections, so send them again. The fields are as last read.
    """

    _core: AsyncCore
    _wire: operations.Snapshot

    @classmethod
    def __from_sdk__(cls, core: AsyncCore, found: operations.Snapshot) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._wire = found
        return made

    @property
    def id(self) -> str:
        return self._wire.id

    @property
    def app_id(self) -> str:
        return self._wire.app_id

    @property
    def sandbox_id(self) -> str | None:
        return self._wire.sandbox_id

    @property
    def created_at(self) -> datetime:
        return moment(self._wire.created_at)

    @property
    def state(self) -> SnapshotState:
        return snapshot_state(self._wire)

    @property
    def mode(self) -> SnapshotMode | Literal["unknown"]:
        """What was asked for."""
        return snapshot_mode(self._wire.mode)

    @property
    def restores(self) -> SnapshotMode | Literal["unknown"]:
        """What a start from it restores; ``filesystem`` if the memory was lost."""
        return snapshot_mode(self._wire.restore)

    @property
    def vcpus(self) -> int:
        return self._wire.vcpus

    @property
    def memory_mb(self) -> int:
        return self._wire.memory_mb

    @property
    def template(self) -> str | None:
        return self._wire.template

    @property
    def template_id(self) -> str | None:
        return self._wire.template_id

    @property
    def build_id(self) -> str | None:
        """The build it is, once it is saved as one of a template."""
        return self._wire.build_id

    @property
    def build_number(self) -> int | None:
        return self._wire.build_number

    @property
    def tags(self) -> tuple[str, ...]:
        return tuple(tag.name for tag in self._wire.tags or ())

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, state={self.state!r}, "
            f"template={self.template!r}, tags={self.tags!r})"
        )

    async def _read(self, deadline: Deadline, hold: bool = False) -> None:
        operation = operations.snapshots_get(self.id, wait="ready" if hold else None)
        self._wire = await self._core.http.send(operation, deadline=deadline)

    async def _settled(self, deadline: Deadline) -> None:
        """Waits out ``creating``."""
        await settle(
            deadline, lambda: self._wire.status == "creating", partial(self._read, deadline)
        )

    async def refresh(self) -> SnapshotState:
        """Read the snapshot again."""
        await self._read(FOREVER)
        return self.state

    async def _patch(
        self,
        *,
        tags: builtins.list[str] | None = None,
        template: str | None = None,
        if_tags: tuple[str, ...] | None = None,
    ) -> None:
        body = operations.SnapshotsUpdateBody(tags=tags, template=template)
        # The tag set is its own version.
        match = None if if_tags is None else f'"{",".join(if_tags)}"'
        self._wire = await self._core.http.send(
            operations.snapshots_update(self.id, body, if_match=match)
        )

    async def _retag(self, tag: str, *, add: bool) -> None:
        """Reads, decides and writes only if the tags are still what was read."""
        attempt = 1
        while True:
            await self._read(FOREVER)
            tags = self.tags
            if (tag in tags) == add:
                return
            after = [*tags, tag] if add else [other for other in tags if other != tag]
            try:
                await self._patch(tags=after, if_tags=tags)
            except VersionConflictError:
                # Nothing was changed: decide again from what is there now.
                if attempt == 5:
                    raise
                attempt += 1
            else:
                return

    async def add_tag(self, tag: str) -> None:
        """Add or move one tag, keeping this snapshot's others. The write is guarded by the tags
        it read: after five tries that found them changed it raises ``version_conflict`` with
        nothing changed.
        """
        await self._retag(tag, add=True)

    async def remove_tag(self, tag: str) -> None:
        """Take one tag off."""
        await self._retag(tag, add=False)

    async def set_tags(self, tags: Strings) -> None:
        """Replace the whole list."""
        await self._patch(tags=strings("tags", tags))

    async def set_template(self, template: str, *, tags: Strings | None = None) -> None:
        """Name it as a version of a template."""
        await self._patch(template=template, tags=None if tags is None else strings("tags", tags))

    async def delete(self) -> None:
        """Delete it. Refused while sandboxes use it (``snapshot_in_use``) or it is tagged
        (``snapshot_tagged``). Sandboxes that are being deleted are waited for, for at most 60
        seconds, so deleting them and then it works.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Deletes a snapshot without reading it first, as ``snapshot.delete()`` does.

        Safe to repeat: one already gone is fine. Sandboxes that are being deleted and still hold it are
        waited for, for at most 60 seconds.

        Args:
            id: The snapshot's ID.

        Raises:
            SnapshotInUseError: A sandbox made from it stays.
            SnapshotTaggedError: It is tagged; ``tags`` says with what.
        """
        await _delete(cls._client(), id)

    @classmethod
    async def get(cls, id: str, *, wait_timeout: Duration | None = None) -> AsyncSnapshot:
        """The snapshot, once it is no longer ``creating``."""
        core = cls._client()
        deadline = Deadline.for_wait(wait_timeout)

        async def work() -> AsyncSnapshot:
            operation = operations.snapshots_get(id)
            found = cls.__from_sdk__(core, await core.http.send(operation, deadline=deadline))
            await found._settled(deadline)
            return found

        known = Known(core.spell, snapshot_id=id)
        return await with_deadline(f"snapshot {id}", known, deadline, work)

    @overload
    @classmethod
    def list(
        cls,
        *,
        sandbox_id: str | None = None,
        status: builtins.list[SnapshotStatus] | tuple[SnapshotStatus, ...] | None = None,
        order: Order = "newest",
    ) -> AsyncPager[AsyncSnapshot]: ...
    @overload
    @classmethod
    def list(
        cls,
        *,
        template: str,
        tag: str | None = None,
        sandbox_id: str | None = None,
        status: builtins.list[SnapshotStatus] | tuple[SnapshotStatus, ...] | None = None,
        order: Order = "newest",
    ) -> AsyncPager[AsyncSnapshot]: ...
    @classmethod
    def list(
        cls,
        *,
        template: str | None = None,
        tag: str | None = None,
        sandbox_id: str | None = None,
        status: builtins.list[SnapshotStatus] | tuple[SnapshotStatus, ...] | None = None,
        order: Order = "newest",
    ) -> AsyncPager[AsyncSnapshot]:
        """Snapshots, newest first. ``tag`` needs a ``template``."""
        core = cls._client()
        if status is not None:
            check_filter("status", status)

        async def load(after: str | None, limit: int | None) -> Page[AsyncSnapshot]:
            found = await core.http.send(
                operations.snapshots_list(
                    sandbox_id=sandbox_id,
                    template=template,
                    tag=tag,
                    status=status or (),
                    sort_by="+created_at" if order == "oldest" else None,
                    after=after,
                    limit=limit,
                )
            )
            return Page(
                tuple(AsyncSnapshot.__from_sdk__(core, item) for item in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)
