"""Snapshots: find them, name them, delete them."""

from __future__ import annotations

import builtins
from datetime import datetime
from functools import partial
from typing import Literal, Self, overload

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default_client import AsyncClientBound
from beyond_sdk._async.delete_when_free import delete_when_free, snapshot_still_held
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._async.polling import poll_while
from beyond_sdk._async.unfinished import run_with_deadline
from beyond_sdk._checks import Strings, check_filter, strings
from beyond_sdk._deadline import NO_DEADLINE, Deadline, Progress
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.pages import Order, Page, following
from beyond_sdk._models.snapshots import (
    SnapshotMode,
    SnapshotState,
    SnapshotStatus,
    snapshot_mode,
    snapshot_state,
)
from beyond_sdk._models.times import Duration, moment
from beyond_sdk.errors import SnapshotTaggedError, VersionConflictError


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.snapshots_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, snapshot_still_held(core, id))
    except SnapshotTaggedError as error:
        found = await core.http.send(operations.snapshots_get(id))
        error.tags = tuple(tag.name for tag in found.tags or ())
        raise


class AsyncSnapshot(AsyncClientBound, SDKHandle):
    """A saved copy of a sandbox, billed until you delete it.

    Take one with ``sandbox.snapshot()`` and start from it with
    ``Sandbox.create(snapshot_id=...)``. The new sandbox has no ``env_vars`` and no connections, so
    give them again. The properties are as last read.
    """

    _core: AsyncCore
    _wire: operations.Snapshot

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: operations.Snapshot) -> Self:
        snapshot = cls.__new__(cls)
        snapshot._core = core
        snapshot._wire = wire
        return snapshot

    @property
    def id(self) -> str:
        """The snapshot's ID."""
        return self._wire.id

    @property
    def app_id(self) -> str:
        """The project it is in. A sandbox made from it is made there."""
        return self._wire.app_id

    @property
    def sandbox_id(self) -> str | None:
        """The sandbox it was taken from, or ``None`` once that one is deleted."""
        return self._wire.sandbox_id

    @property
    def created_at(self) -> datetime:
        """When it was asked for."""
        return moment(self._wire.created_at)

    @property
    def state(self) -> SnapshotState:
        """Whether it is being captured, ready or failed, with what goes with each."""
        return snapshot_state(self._wire)

    @property
    def mode(self) -> SnapshotMode | Literal["unknown"]:
        """What was asked for: ``memory`` or ``filesystem``."""
        return snapshot_mode(self._wire.mode)

    @property
    def restores(self) -> SnapshotMode | Literal["unknown"]:
        """What a start from it brings back: ``filesystem`` if the memory was lost."""
        return snapshot_mode(self._wire.restore)

    @property
    def vcpus(self) -> int:
        """The CPUs a sandbox made from it gets unless ``create`` says otherwise."""
        return self._wire.vcpus

    @property
    def memory_mb(self) -> int:
        """The memory in MiB a sandbox made from it gets unless ``create`` says otherwise."""
        return self._wire.memory_mb

    @property
    def template(self) -> str | None:
        """The name of the template it is a build of, or ``None``."""
        return self._wire.template

    @property
    def template_id(self) -> str | None:
        """The ID of that template, or ``None``."""
        return self._wire.template_id

    @property
    def build_id(self) -> str | None:
        """The ID of the build it is, or ``None`` if it is of no template."""
        return self._wire.build_id

    @property
    def build_number(self) -> int | None:
        """The number of that build in its template, or ``None``."""
        return self._wire.build_number

    @property
    def tags(self) -> tuple[str, ...]:
        """The template tags on it, in order of name."""
        return tuple(tag.name for tag in self._wire.tags or ())

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, state={self.state!r}, "
            f"template={self.template!r}, tags={self.tags!r})"
        )

    async def _read(self, deadline: Deadline, *, hold: bool = False) -> None:
        operation = operations.snapshots_get(self.id, wait="ready" if hold else None)
        self._wire = await self._core.http.send(operation, deadline=deadline)

    async def _wait_until_captured(self, deadline: Deadline) -> None:
        """Waits out ``creating``. The SDK's own, as ``_from_sdk`` is."""
        await poll_while(
            deadline, lambda: self._wire.status == "creating", partial(self._read, deadline)
        )

    async def refresh(self) -> SnapshotState:
        """Read the snapshot again.

        Returns:
            Its state as of now.

        Raises:
            NotFoundError: The snapshot is gone.
        """
        await self._read(NO_DEADLINE)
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
            await self._read(NO_DEADLINE)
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
        """Add one tag, or move it here from another build, keeping this snapshot's other tags.

        Args:
            tag: The tag. The snapshot needs a template.

        Raises:
            TemplateRequiredError: It has no template. Use ``set_template`` first.
            VersionConflictError: The tags kept changing while it tried; nothing was changed.
        """
        await self._retag(tag, add=True)

    async def remove_tag(self, tag: str) -> None:
        """Take one tag off. A tag it does not have is not an error.

        Args:
            tag: The tag.

        Raises:
            VersionConflictError: The tags kept changing while it tried; nothing was changed.
        """
        await self._retag(tag, add=False)

    async def set_tags(self, tags: Strings) -> None:
        """Replace all its tags.

        Args:
            tags: The tags it is to have. An empty list takes all off.

        Raises:
            TemplateRequiredError: It has no template.
        """
        await self._patch(tags=strings("tags", tags))

    async def set_template(self, template: str, *, tags: Strings | None = None) -> None:
        """Save it as a build of a template.

        A snapshot keeps the first template it is given.

        Args:
            template: The template's name. It is made if it is not there.
            tags: Tags for the build. Left out, they stay as they are.

        Raises:
            TemplateFixedError: It already has another template.
        """
        await self._patch(template=template, tags=None if tags is None else strings("tags", tags))

    async def delete(self) -> None:
        """Delete the snapshot.

        One that is gone is not an error. If the sandboxes that use it are being deleted, this waits
        for them, for at most 60 seconds.

        Raises:
            SnapshotInUseError: A sandbox made from it stays.
            SnapshotTaggedError: It is tagged; ``tags`` says with what.
            SnapshotNotReadyError: It is still being captured.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Delete a snapshot by its ID, without reading it first.

        It does what ``snapshot.delete()`` does. One that is gone is not an error.

        Args:
            id: The snapshot's ID.

        Raises:
            SnapshotInUseError: A sandbox made from it stays.
            SnapshotTaggedError: It is tagged; ``tags`` says with what.
            SnapshotNotReadyError: It is still being captured.
        """
        await _delete(cls._client(), id)

    @classmethod
    async def get(cls, id: str, *, wait_timeout: Duration | None = None) -> AsyncSnapshot:
        """Read a snapshot by its ID, waiting while it is being captured.

        Args:
            id: The snapshot's ID.
            wait_timeout: How long to wait, in seconds or as a ``timedelta``. ``math.inf`` is no
                limit. Left out, 10 minutes.

        Returns:
            The snapshot, ready or failed.

        Raises:
            NotFoundError: There is no such snapshot.
            WaitTimeoutError: It was still being captured after ``wait_timeout``.
        """
        core = cls._client()
        deadline = Deadline.for_wait(wait_timeout)

        async def work() -> AsyncSnapshot:
            operation = operations.snapshots_get(id)
            found = cls._from_sdk(core, await core.http.send(operation, deadline=deadline))
            await found._wait_until_captured(deadline)
            return found

        known = Progress(core.call_name, snapshot_id=id)
        return await run_with_deadline(f"snapshot {id}", known, deadline, work)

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
        """List snapshots.

        Args:
            template: Only builds of this template, by name. Left out, any.
            tag: Only the one with this tag, which needs ``template``. Left out, any.
            sandbox_id: Only those taken from this sandbox. Left out, any.
            status: Only those in one of these states. An empty list is refused. Left out, any.
            order: ``"newest"`` or ``"oldest"`` first. Left out, newest.

        Returns:
            A pager over the snapshots.
        """
        core = cls._client()
        if status is not None:
            check_filter("status", status)

        async def load(after: str | None, limit: int | None) -> Page[AsyncSnapshot]:
            answer = await core.http.send(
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
                tuple(AsyncSnapshot._from_sdk(core, item) for item in answer.data),
                following(answer),
            )

        return paged(load)
