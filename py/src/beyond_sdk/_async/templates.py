"""Templates: build one, find them, delete one."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Self, overload

from .._generated import platform as operations
from .._made import SdkMade
from .._pages import Page
from .._spell import Spell
from .._stored import (
    AutoRebuild,
    BuildRepo,
    DefaultBuild,
    LatestBuild,
    auto_rebuild,
    latest_build,
)
from .._time import Duration, duration
from .._waiting import Deadline
from ..errors import BadInputError
from .builds import AsyncBuild, start_build
from .core import AsyncCore
from .default import AsyncBound
from .held import delete_when_free, template_stays
from .pager import AsyncPager, paged


def _not_an_id(error: BadInputError, spell: Spell, id: str) -> BadInputError:
    """A name given where the ID goes: say where the ID is found."""
    if not str(error).startswith("template_id "):
        return error
    better = BadInputError(
        f'"{id}" is not a template ID.', status=error.status, request_id=error.request_id
    )
    better.hint = spell("Find the ID with Template.list(search=...), where search is the name.")
    return better


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.templates_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, template_stays(core, id))
    except BadInputError as error:
        raise _not_an_id(error, core.spell, id) from error


class AsyncTemplate(AsyncBound, SdkMade):
    """A name with numbered builds, unique within an app.

    ``Sandbox.create(template=name)`` starts the default build, the highest-numbered ready one;
    ``name:tag`` starts the build carrying that tag. A name can mean another build a moment
    later, so start by ``snapshot_id`` when it matters. The fields are as last read.
    """

    _core: AsyncCore
    _wire: operations.Template

    @classmethod
    def __from_sdk__(cls, core: AsyncCore, found: operations.Template) -> Self:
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
    def name(self) -> str:
        return self._wire.name

    @property
    def build_count(self) -> int:
        return self._wire.build_count

    @property
    def default_build(self) -> DefaultBuild | None:
        """What a start by name uses."""
        ready = self._wire.default_build
        return None if ready is None else DefaultBuild(ready.id, ready.number, ready.snapshot_id)

    @property
    def latest_build(self) -> LatestBuild | None:
        """The highest-numbered build, whatever became of it."""
        return latest_build(self._wire.latest_build)

    @property
    def auto_rebuild(self) -> AutoRebuild | None:
        """``None``: Auto-rebuild is off."""
        return auto_rebuild(self._wire.auto_rebuild)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, name={self.name!r}, "
            f"build_count={self.build_count})"
        )

    async def update(self, *, auto_rebuild: bool) -> None:
        """Turn Auto-rebuild on or off.

        On, the followed branch is checked once an hour and a new commit is built once, so
        whoever can push to the branch changes what new sandboxes start from. Each automatic
        build is billed like any build, and older automatic ones are deleted: tag one to keep
        it. ``True`` follows the newest repository build that names a branch, and raises
        ``no_repository_build`` with none. ``False`` never stops a build already started.
        """
        body = operations.TemplatesUpdateBody(auto_rebuild=auto_rebuild)
        self._wire = await self._core.http.send(operations.templates_update(self.id, body))

    @overload
    @classmethod
    async def build(
        cls,
        name: str,
        *,
        repo: BuildRepo,
        setup: str | None = None,
        auto_rebuild: bool = False,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        on_output: Callable[[str], None] | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild: ...
    @overload
    @classmethod
    async def build(
        cls,
        name: str,
        *,
        setup: str,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        on_output: Callable[[str], None] | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild: ...
    @classmethod
    async def build(
        cls,
        name: str,
        *,
        repo: BuildRepo | None = None,
        setup: str | None = None,
        auto_rebuild: bool = False,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        on_output: Callable[[str], None] | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild:
        """``Build.start`` then ``wait``, under one time limit. A failed build raises
        ``build_failed``. Cancelling or timing out stops the waiting, not the build.
        """
        limit = None if wait_timeout is None else duration("wait_timeout", wait_timeout)
        began = time.monotonic()
        started = await start_build(
            core := cls._client(),
            core.spell("Template.build"),
            name,
            repo=repo,
            setup=setup,
            auto_rebuild=auto_rebuild,
            app_id=app_id,
            note=note,
            idempotency_key=idempotency_key,
            wait_timeout=limit,
        )
        # One limit for the whole call.
        left = None if limit is None else max(0.001, limit - (time.monotonic() - began))
        return await started.wait(on_output=on_output, wait_timeout=left)

    @classmethod
    async def get(cls, id: str) -> Self:
        core = cls._client()
        try:
            return cls.__from_sdk__(core, await core.http.send(operations.templates_get(id)))
        except BadInputError as error:
            raise _not_an_id(error, core.spell, id) from error

    async def delete(self) -> None:
        """Every build, tag and snapshot of it, all or nothing; no sandbox is ever deleted.
        Refused while a build is unfinished (``build_in_progress``) or a sandbox made from one
        exists (``snapshot_in_use``); sandboxes that are being deleted are waited for, for at
        most 60 seconds. One already gone is fine.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Deletes a template without reading it first, as ``template.delete()`` does.

        Safe to repeat: one already gone is fine. Sandboxes that are being deleted and still hold it are
        waited for, for at most 60 seconds.

        Args:
            id: The template's ID.

        Raises:
            BuildInProgressError: A build of it is unfinished.
            SnapshotInUseError: A sandbox made from it stays.
        """
        await _delete(cls._client(), id)

    @classmethod
    def list(
        cls, *, app_id: str | None = None, search: str | None = None
    ) -> AsyncPager[AsyncTemplate]:
        """Templates. ``search`` matches the name."""
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncTemplate]:
            found = await core.http.send(
                operations.templates_list(app_id=app_id, search=search, after=after, limit=limit)
            )
            return Page(
                tuple(AsyncTemplate.__from_sdk__(core, item) for item in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)
