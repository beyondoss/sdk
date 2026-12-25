"""Builds: start one, wait for it, follow its output, retry and delete it."""

from __future__ import annotations

import logging
import uuid
import warnings
from collections.abc import AsyncIterator, Callable
from datetime import datetime
from functools import partial
from typing import Literal, Self, overload

from .._build_output import SEAM, Given
from .._generated import platform as operations
from .._guards import sentence
from .._io_async import sleep
from .._made import SdkMade
from .._pages import Page
from .._stored import (
    BuildOutput,
    BuildRepo,
    BuildState,
    BuiltRepo,
    build_output,
    build_state,
    built_repo,
    repo_body,
)
from .._time import Duration, moment, optional_moment
from .._waiting import FOREVER, Deadline, Keyed, Known, unanswered
from ..errors import (
    BadInputError,
    BeyondError,
    BuildFailedError,
    ForbiddenError,
    ProtocolError,
    SnapshotTaggedError,
)
from .builder_output import builder_output
from .core import AsyncCore
from .default import AsyncBound
from .held import build_stays, delete_when_free
from .pager import AsyncPager, paged
from .waiting import outlast, send_keyed, settle, with_deadline

#: How much of the output a ``build_failed`` error carries.
_TAIL = 4096


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.builds_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, build_stays(core, id))
    except SnapshotTaggedError as error:
        found = await core.http.send(operations.builds_get(id))
        error.tags = tuple(tag.name for tag in found.tags)
        raise


class AsyncBuild(AsyncBound, SdkMade):
    """One numbered build of a template. Failed builds are removed after 30 days. The fields are
    as last read.
    """

    _core: AsyncCore
    _wire: operations.Build
    #: A list leaves out ``setup`` and ``output``.
    _listed: bool

    @classmethod
    def __from_sdk__(
        cls, core: AsyncCore, found: operations.Build, *, listed: bool = False
    ) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._wire = found
        made._listed = listed
        return made

    @property
    def id(self) -> str:
        return self._wire.id

    @property
    def app_id(self) -> str:
        return self._wire.app_id

    @property
    def template_id(self) -> str:
        return self._wire.template_id

    @property
    def template(self) -> str:
        return self._wire.template

    @property
    def number(self) -> int:
        return self._wire.number

    @property
    def source(self) -> Literal["repo", "setup", "sandbox", "unknown"]:
        match self._wire.source:
            case "repo" | "setup" | "sandbox" as source:
                return source
            case _:
                return "unknown"

    @property
    def automatic(self) -> bool:
        """Auto-rebuild made it."""
        return self._wire.automatic

    @property
    def note(self) -> str | None:
        return self._wire.note

    @property
    def tags(self) -> tuple[str, ...]:
        return tuple(tag.name for tag in self._wire.tags)

    @property
    def repo(self) -> BuiltRepo | None:
        return built_repo(self._wire.repo)

    @property
    def snapshot_id(self) -> str | None:
        """Its saved disk, from the capture on."""
        return self._wire.snapshot_id

    @property
    def sandbox_id(self) -> str | None:
        """The sandbox it was saved from, while that one exists."""
        return self._wire.sandbox_id

    @property
    def created_at(self) -> datetime:
        return moment(self._wire.created_at)

    @property
    def completed_at(self) -> datetime | None:
        return optional_moment(self._wire.completed_at)

    @property
    def state(self) -> BuildState:
        return build_state(self._wire)

    @property
    def output(self) -> BuildOutput | None:
        """``None`` when not shown: it needs the right to create snapshots, a listed build has
        none until ``refresh()``, and so does a repository build with no setup commands.
        """
        return build_output(self._wire)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, template={self.template!r}, "
            f"number={self.number}, state={self.state!r})"
        )

    async def _read(self, deadline: Deadline, hold: bool = False) -> None:
        operation = operations.builds_get(self.id, wait="ready" if hold else None)
        self._wire = await self._core.http.send(operation, deadline=deadline)
        self._listed = False

    async def refresh(self) -> BuildState:
        """Read the build again."""
        await self._read(FOREVER)
        return self.state

    async def wait(
        self,
        *,
        on_output: Callable[[str], None] | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild:
        """Wait until ready; ``on_output`` gets the output as ``follow()`` gives it.

        A failed build raises ``build_failed`` with the exit code and the end of the output. The
        commands have at most 30 minutes, but saving the disk can take longer: ``wait_timeout``
        (default 10 minutes) is your limit, and running out of it leaves the build running.
        """
        known = Known(self._core.spell, build_id=self.id, made=True)
        deadline = Deadline.for_wait(wait_timeout)

        async def work() -> AsyncBuild:
            if on_output is not None:
                await self._report(on_output, deadline)
            if self._listed:
                await self._read(deadline)
            await settle(
                deadline,
                lambda: self._wire.status in ("building", "capturing"),
                partial(self._read, deadline),
            )
            if self.state.status == "ready":
                return self
            raise self._failure()

        return await with_deadline(f"build {self.id}", known, deadline, work)

    def _failure(self) -> BeyondError:
        state = self.state
        if state.status != "failed":
            word = state.api_status if state.status == "unknown" else state.status
            return ProtocolError(
                f"Build {self.id} stopped in a state this SDK does not know: {word}."
            )
        output = self.output
        tail = None if output is None else output.text[-_TAIL:]
        error = BuildFailedError(
            f"Build {self.id} ({self.template} #{self.number}) failed: "
            f"{sentence(str(state.error_message))}",
            reason=state.error_code,
            exit_code=state.exit_code,
            output_tail=tail or None,
        )
        error.build_id = self.id
        return error

    async def _report(self, on_output: Callable[[str], None], deadline: Deadline) -> None:
        """Feeds ``on_output``. Only what it raises itself fails the wait."""
        output = self._follow(deadline)
        while True:
            try:
                text = await anext(output, None)
            except BeyondError as error:
                if deadline.passed:
                    raise
                # The build's outcome matters more than its log, but say so.
                message = f"The output of build {self.id} stopped: {error}"
                try:
                    warnings.warn(message, stacklevel=2)
                except UserWarning:
                    # Warnings are turned into errors: the wait must still go on.
                    logging.getLogger("beyond_sdk").warning("%s", message)
                return
            if text is None:
                return
            on_output(text)

    def follow(self) -> AsyncIterator[str]:
        """The output of the build's commands as it is produced, read from the builder sandbox.
        Once the builder is gone it goes on from the stored copy, which holds the last 64 KiB
        with secrets masked. Where the two cannot be joined exactly, a line starting
        ``[beyond:`` says so.
        """
        return self._follow(FOREVER)

    async def _follow(self, deadline: Deadline) -> AsyncIterator[str]:
        # Its own copy: what reads here must not change the handle under a reader.
        build = type(self).__from_sdk__(self._core, self._wire, listed=self._listed)
        given = Given()

        async def read() -> None:
            await outlast(deadline, partial(build._read, deadline))

        await read()
        delay = 0.2
        while build._wire.status == "building":
            attached = False
            try:
                async for text, dropped in builder_output(self._core, build.id, deadline):
                    attached = True
                    given.add(text)
                    yield SEAM + text if dropped else text
            except BeyondError as error:
                await read()
                if build._wire.status != "building":
                    break
                # The builder or its job is not there yet.
                early = error.code in ("not_found", "job_not_found", "unavailable")
                if attached or not (early or unanswered(error)):
                    raise
            else:
                return  # The whole output, to its end.
            await sleep(deadline.pause(delay))
            delay = min(delay * 1.5, 2.0)
            await read()
        # The builder is done with: the rest is what was stored.
        output = build.output
        if output is None:
            if build.source == "setup" or not given.nothing:
                raise ForbiddenError(
                    f"This key may not read the stored output of build {build.id}."
                )
            return
        rest = given.rest(output.text, output.truncated)
        if rest:
            yield rest

    async def retry(self, *, idempotency_key: str | None = None) -> AsyncBuild:
        """The same inputs and the same commit, as a new build under a new key. A saved sandbox
        cannot be retried: take a new snapshot.
        """
        await self._read(FOREVER)
        setup = self._wire.setup
        repo = self.repo
        if self.source == "sandbox":
            error = BadInputError(
                f"Build {self.id} was saved from a sandbox, so there is nothing to run again."
            )
            error.hint = "Take a new snapshot() of a sandbox instead."
            raise error
        if self.source == "setup" and setup is None:
            raise ForbiddenError(
                f"This key may not read the setup commands of build {self.id}, so it cannot repeat them."
            )
        code: BuildRepo | None = None
        if repo is not None:
            code = {"url": repo.url}
            if repo.ref is not None:
                code["ref"] = repo.ref
            if repo.sha is not None:
                code["sha"] = repo.sha
            if repo.connection_id is not None:
                code["connection_id"] = repo.connection_id
        if setup is None and code is None:
            raise ProtocolError(f"Build {self.id} has neither a repository nor setup commands.")
        return await start_build(
            self._core,
            self._core.spell("build.retry"),
            self.template,
            app_id=self.app_id,
            note=self.note,
            setup=setup,
            repo=code,
            auto_rebuild=False,
            idempotency_key=idempotency_key,
            wait_timeout=None,
        )

    async def delete(self) -> None:
        """Stops a running build, or deletes a finished one with its snapshot. Refused while it
        is being saved (``snapshot_not_ready``), used by a sandbox (``snapshot_in_use``) or tagged
        (``snapshot_tagged``). Sandboxes that are being deleted are waited for, for at most 60
        seconds. One already gone is fine.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Deletes a build without reading it first, as ``build.delete()`` does.

        Safe to repeat: one already gone is fine. Sandboxes that are being deleted and still hold it are
        waited for, for at most 60 seconds.

        Args:
            id: The build's ID.

        Raises:
            SnapshotInUseError: A sandbox made from it stays.
            SnapshotTaggedError: It is tagged; ``tags`` says with what.
            SnapshotNotReadyError: It is being saved.
        """
        await _delete(cls._client(), id)

    @overload
    @classmethod
    async def start(
        cls,
        template: str,
        *,
        repo: BuildRepo,
        setup: str | None = None,
        auto_rebuild: bool = False,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild: ...
    @overload
    @classmethod
    async def start(
        cls,
        template: str,
        *,
        setup: str,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild: ...
    @classmethod
    async def start(
        cls,
        template: str,
        *,
        repo: BuildRepo | None = None,
        setup: str | None = None,
        auto_rebuild: bool = False,
        app_id: str | None = None,
        note: str | None = None,
        idempotency_key: str | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild:
        """Start a build and return as soon as it exists. What to build: a repository, setup
        commands or both. No variables, secrets or local folders, and the setup text is stored:
        put no secret in it. The same ``idempotency_key`` returns the first build, whatever became
        of it. ``auto_rebuild`` builds each new commit of the branch, billed like any build.
        ``wait_timeout`` limits the request only.
        """
        return await start_build(
            core := cls._client(),
            core.spell("Build.start"),
            template,
            repo=repo,
            setup=setup,
            auto_rebuild=auto_rebuild,
            app_id=app_id,
            note=note,
            idempotency_key=idempotency_key,
            wait_timeout=wait_timeout,
        )

    @classmethod
    async def get(cls, id: str) -> Self:
        core = cls._client()
        return cls.__from_sdk__(core, await core.http.send(operations.builds_get(id)))

    @classmethod
    def list(cls, template_id: str, *, search: str | None = None) -> AsyncPager[AsyncBuild]:
        """A template's builds, highest number first. ``search`` matches the number (``31`` or
        ``#31``), the note, the commit title, the start of the commit and a tag.
        """
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncBuild]:
            found = await core.http.send(
                operations.builds_list(
                    template_id=template_id, search=search, after=after, limit=limit
                )
            )
            return Page(
                tuple(AsyncBuild.__from_sdk__(core, item, listed=True) for item in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)


async def start_build(
    core: AsyncCore,
    call: str,
    template: str,
    *,
    repo: BuildRepo | None,
    setup: str | None,
    auto_rebuild: bool,
    app_id: str | None,
    note: str | None,
    idempotency_key: str | None,
    wait_timeout: Duration | None,
) -> AsyncBuild:
    if repo is None and auto_rebuild:
        raise BadInputError("auto_rebuild follows a repository's branch: pass repo.")
    key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
    code = None if repo is None else repo_body(repo)
    known = Known(core.spell)
    keyed = Keyed(call=call, idempotency_key=key, given=idempotency_key is not None)
    deadline = Deadline.for_wait(wait_timeout)

    async def work() -> AsyncBuild:
        body = operations.BuildsCreateBody(
            app_id=await core.default_app(deadline) if app_id is None else app_id,
            template=template,
            note=note,
            setup=setup,
            auto_rebuild=True if auto_rebuild else None,
            repo=code,
        )
        operation = operations.builds_create(body, idempotency_key=key)
        send = partial(core.http.send, operation, deadline=deadline)
        return AsyncBuild.__from_sdk__(core, await send_keyed(known, keyed, deadline, send))

    return await with_deadline(f"start of a build of {template}", known, deadline, work)
