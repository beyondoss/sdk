"""Templates: build one, find them, delete one."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Self, overload

from beyond_sdk._async.builds import AsyncBuild, start_build
from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default_client import AsyncClientBound
from beyond_sdk._async.delete_when_free import delete_when_free, template_still_held
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._call_names import CallNames
from beyond_sdk._deadline import Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.builds import BuildRepo
from beyond_sdk._models.pages import Page, following
from beyond_sdk._models.templates import (
    AutoRebuild,
    DefaultBuild,
    LatestBuild,
    auto_rebuild,
    latest_build,
)
from beyond_sdk._models.times import Duration, duration
from beyond_sdk.errors import BadInputError


def _not_an_id(error: BadInputError, call_name: CallNames, id: str) -> BadInputError:
    """A name given where the ID goes: say where the ID is found."""
    if not str(error).startswith("template_id "):
        return error
    better = BadInputError(
        f'"{id}" is not a template ID.', status=error.status, request_id=error.request_id
    )
    better.hint = call_name("Find the ID with Template.list(search=...), where search is the name.")
    return better


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.templates_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, template_still_held(core, id))
    except BadInputError as error:
        raise _not_an_id(error, core.call_name, id) from error


class AsyncTemplate(AsyncClientBound, SDKHandle):
    """A name with numbered builds, unique within a project.

    ``Sandbox.create(template=name)`` starts the default build, the highest-numbered ready one;
    ``name:tag`` starts the build with that tag. A name can mean another build a moment later, so
    start by ``snapshot_id`` when it matters. The properties are as last read.
    """

    _core: AsyncCore
    _wire: operations.Template

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: operations.Template) -> Self:
        template = cls.__new__(cls)
        template._core = core
        template._wire = wire
        return template

    @property
    def id(self) -> str:
        """The template's ID."""
        return self._wire.id

    @property
    def app_id(self) -> str:
        """The project it is in."""
        return self._wire.app_id

    @property
    def name(self) -> str:
        """The name a ``create`` starts it by."""
        return self._wire.name

    @property
    def build_count(self) -> int:
        """How many builds it has, whatever became of them."""
        return self._wire.build_count

    @property
    def default_build(self) -> DefaultBuild | None:
        """The build a start by name uses, or ``None`` if no build is ready."""
        ready = self._wire.default_build
        return None if ready is None else DefaultBuild(ready.id, ready.number, ready.snapshot_id)

    @property
    def latest_build(self) -> LatestBuild | None:
        """The highest-numbered build, whatever became of it, or ``None`` with no build."""
        return latest_build(self._wire.latest_build)

    @property
    def auto_rebuild(self) -> AutoRebuild | None:
        """What Auto-rebuild follows, or ``None`` when it is off."""
        return auto_rebuild(self._wire.auto_rebuild)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, name={self.name!r}, "
            f"build_count={self.build_count})"
        )

    async def update(self, *, auto_rebuild: bool) -> None:
        """Turn Auto-rebuild on or off.

        When it is on, the followed branch is checked regularly and a new commit is built once.
        So whoever can push to the branch changes what new sandboxes start from. Each automatic
        build is billed like any build, and older automatic ones are deleted: tag one to keep it.

        Args:
            auto_rebuild: ``True`` follows the newest repository build that names a branch.
                ``False`` stops following; a build that has started goes on.

        Raises:
            NoRepositoryBuildError: No build names a branch to follow.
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
        """Build a template and wait until the build is ready.

        It is ``Build.start`` followed by ``wait``, under one time limit. Give ``repo``, ``setup``
        or both. A build is billed for the time it runs. If the call is cancelled or interrupted, or
        runs out of time, the build goes on. No variables or secrets reach it, and the setup text is
        stored: put no secret in it.

        Args:
            name: The template's name. It is made if it is not there.
            repo: The code to check out, ``{"url": ...}`` with an optional ``ref``, ``sha`` and
                ``connection_id``. Left out, none.
            setup: Shell commands to run. The API limits their size and how long they run. Left out,
                none.
            auto_rebuild: Build each new commit of the branch from now on, which needs ``repo``.
                Left out, off.
            app_id: The project. Left out, the workspace's default project.
            note: A note on the build. Left out, none.
            idempotency_key: The same key returns the first build, whatever became of it. Left out,
                a new key.
            on_output: Called with the output of the commands as it is produced. Left out, the
                output is not read.
            wait_timeout: How long the whole call may take, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes. Running out keeps the build.

        Returns:
            The ready build.

        Raises:
            BuildFailedError: It failed; ``reason``, ``exit_code`` and ``output_tail`` say why.
            WaitTimeoutError: ``wait_timeout`` ran out. The error names the build.

        Example:
            ```python
            build = await AsyncTemplate.build(
                "web",
                setup="apt-get install -y ripgrep",
                on_output=lambda text: print(text, end=""),
            )
            async with AsyncSandbox.create(template="web") as sandbox:
                print(build.number, sandbox.id)
            ```
        """
        limit = None if wait_timeout is None else duration("wait_timeout", wait_timeout)
        began = time.monotonic()
        started = await start_build(
            core := cls._client(),
            core.call_name("Template.build"),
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
        """Read a template by its ID.

        Args:
            id: The template's ID, not its name. ``list(search=name)`` finds the ID.

        Returns:
            The template.

        Raises:
            NotFoundError: There is no such template.
        """
        core = cls._client()
        try:
            return cls._from_sdk(core, await core.http.send(operations.templates_get(id)))
        except BadInputError as error:
            raise _not_an_id(error, core.call_name, id) from error

    async def delete(self) -> None:
        """Delete the template with every build, tag and snapshot of it: all, or nothing.

        No sandbox is ever deleted. One that is gone is not an error. If the sandboxes made from it
        are being deleted, this waits for them, for at most 60 seconds.

        Raises:
            BuildInProgressError: A build of it is unfinished.
            SnapshotInUseError: A sandbox made from it stays.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Delete a template by its ID, without reading it first.

        It does what ``template.delete()`` does.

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
        """List templates.

        Args:
            app_id: Only this project's. Left out, every project's.
            search: Only those whose name matches. Left out, all.

        Returns:
            A pager over the templates.
        """
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncTemplate]:
            answer = await core.http.send(
                operations.templates_list(app_id=app_id, search=search, after=after, limit=limit)
            )
            return Page(
                tuple(AsyncTemplate._from_sdk(core, item) for item in answer.data),
                following(answer),
            )

        return paged(load)
