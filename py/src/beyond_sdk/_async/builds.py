"""Builds: start one, wait for it, follow its output, retry and delete it."""

from __future__ import annotations

import logging
import uuid
import warnings
from collections.abc import AsyncIterator, Callable
from datetime import datetime
from functools import partial
from typing import Literal, Self, overload

from beyond_sdk._async.builder_output import builder_output
from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.default_client import AsyncClientBound
from beyond_sdk._async.delete_when_free import build_still_held, delete_when_free
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._async.polling import poll_while, read_until_answered
from beyond_sdk._async.unfinished import run_with_deadline, send_repeatable
from beyond_sdk._build_log import GAP_NOTICE, BeyondOutputWarning, SeenOutput
from beyond_sdk._checks import as_sentence
from beyond_sdk._deadline import NO_DEADLINE, Deadline, Progress, RepeatableRequest, got_no_answer
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._io_async import sleep
from beyond_sdk._models.builds import (
    BuildOutput,
    BuildRepo,
    BuildState,
    BuiltRepo,
    build_output,
    build_state,
    built_repo,
    repo_body,
)
from beyond_sdk._models.pages import Page, following
from beyond_sdk._models.times import Duration, moment, optional_moment
from beyond_sdk.errors import (
    BadInputError,
    BeyondError,
    BuildFailedError,
    ForbiddenError,
    ProtocolError,
    SnapshotTaggedError,
)

#: How much of the output a ``build_failed`` error carries.
_TAIL = 4096


async def _delete(core: AsyncCore, id: str) -> None:
    async def send(deadline: Deadline) -> None:
        await core.http.send(operations.builds_delete(id), deadline=deadline)

    try:
        await delete_when_free(send, build_still_held(core, id))
    except SnapshotTaggedError as error:
        found = await core.http.send(operations.builds_get(id))
        error.tags = tuple(tag.name for tag in found.tags)
        raise


class AsyncBuild(AsyncClientBound, SDKHandle):
    """One numbered build of a template.

    ``Template.build`` makes one and waits for it; ``start`` returns as soon as it exists.
    The API removes failed builds after a while. The properties are as last read.
    """

    _core: AsyncCore
    _wire: operations.Build
    #: A list leaves out ``setup`` and ``output``.
    _listed: bool

    @classmethod
    def _from_sdk(cls, core: AsyncCore, wire: operations.Build, *, listed: bool = False) -> Self:
        build = cls.__new__(cls)
        build._core = core
        build._wire = wire
        build._listed = listed
        return build

    @property
    def id(self) -> str:
        """The build's ID."""
        return self._wire.id

    @property
    def app_id(self) -> str:
        """The project it is in."""
        return self._wire.app_id

    @property
    def template_id(self) -> str:
        """The ID of its template."""
        return self._wire.template_id

    @property
    def template(self) -> str:
        """The name of its template."""
        return self._wire.template

    @property
    def number(self) -> int:
        """Its number in the template, never used again."""
        return self._wire.number

    @property
    def source(self) -> Literal["repo", "setup", "sandbox", "unknown"]:
        """What it was made from: a repository, setup commands or a saved sandbox."""
        match self._wire.source:
            case "repo" | "setup" | "sandbox" as source:
                return source
            case _:
                return "unknown"

    @property
    def automatic(self) -> bool:
        """Whether Auto-rebuild made it."""
        return self._wire.automatic

    @property
    def note(self) -> str | None:
        """The note it was given, or ``None``."""
        return self._wire.note

    @property
    def tags(self) -> tuple[str, ...]:
        """The template tags on it, in order of name."""
        return tuple(tag.name for tag in self._wire.tags)

    @property
    def repo(self) -> BuiltRepo | None:
        """The code it checked out, or ``None`` if it has no repository."""
        return built_repo(self._wire.repo)

    @property
    def snapshot_id(self) -> str | None:
        """Its saved disk, from the capture on; ``None`` before that."""
        return self._wire.snapshot_id

    @property
    def sandbox_id(self) -> str | None:
        """The sandbox it was saved from, while that one exists; else ``None``."""
        return self._wire.sandbox_id

    @property
    def created_at(self) -> datetime:
        """When it was asked for."""
        return moment(self._wire.created_at)

    @property
    def completed_at(self) -> datetime | None:
        """When it finished, or ``None`` while it runs and for a failed capture."""
        return optional_moment(self._wire.completed_at)

    @property
    def state(self) -> BuildState:
        """Whether it is running, ready or failed, with what goes with each."""
        return build_state(self._wire)

    @property
    def output(self) -> BuildOutput | None:
        """The setup commands and the end of their output, or ``None`` when they are not shown.

        They are shown to a key that may create snapshots. A listed build has none until
        ``refresh()``, and neither has a repository build with no setup commands.
        """
        return build_output(self._wire)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(id={self.id!r}, template={self.template!r}, "
            f"number={self.number}, state={self.state!r})"
        )

    async def _read(self, deadline: Deadline, *, hold: bool = False) -> None:
        operation = operations.builds_get(self.id, wait="ready" if hold else None)
        self._wire = await self._core.http.send(operation, deadline=deadline)
        self._listed = False

    async def refresh(self) -> BuildState:
        """Read the build again.

        Returns:
            Its state as of now.

        Raises:
            NotFoundError: The build is gone.
        """
        await self._read(NO_DEADLINE)
        return self.state

    async def wait(
        self,
        *,
        on_output: Callable[[str], None] | None = None,
        wait_timeout: Duration | None = None,
    ) -> AsyncBuild:
        """Wait until the build is ready.

        The API limits how long the commands run, and saving the disk after them can take longer.
        Running out of time leaves the build running.

        Args:
            on_output: Called with the output as ``follow()`` gives it. Left out, the output is not
                read.
            wait_timeout: How long to wait, in seconds or as a ``timedelta``. ``math.inf`` is no
                limit. Left out, 10 minutes.

        Returns:
            This build, read again.

        Raises:
            BuildFailedError: It failed; ``reason``, ``exit_code`` and ``output_tail`` say why.
            WaitTimeoutError: ``wait_timeout`` ran out.
        """
        progress = Progress(self._core.call_name, build_id=self.id, created=True)
        deadline = Deadline.for_wait(wait_timeout)

        async def work() -> AsyncBuild:
            if on_output is not None:
                await self._report(on_output, deadline)
            if self._listed:
                await self._read(deadline)
            await poll_while(
                deadline,
                lambda: self._wire.status in ("building", "capturing"),
                partial(self._read, deadline),
            )
            if self.state.status == "ready":
                return self
            raise self._failure()

        return await run_with_deadline(f"build {self.id}", progress, deadline, work)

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
            f"{as_sentence(str(state.error_message))}",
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
                    warnings.warn(message, BeyondOutputWarning, stacklevel=2)
                except BeyondOutputWarning:
                    # Warnings are turned into errors: the wait must still go on.
                    logging.getLogger("beyond_sdk").warning("%s", message)
                return
            if text is None:
                return
            on_output(text)

    def follow(self, *, wait_timeout: Duration | None = None) -> AsyncIterator[str]:
        """Read the output of the build's commands as it is produced.

        It comes from the sandbox that builds. Once that one is gone, it goes on from the stored
        copy, which holds the end of the output with secrets masked. Where the two cannot be joined
        exactly, a line starting ``[beyond:`` says so.

        Args:
            wait_timeout: How long to read for, from this call on, in seconds or as a
                ``timedelta``. Left out, until the commands end.

        Returns:
            An iterator over pieces of text, which ends when the commands do.

        Raises:
            ForbiddenError: This key may not read the stored output.
            WaitTimeoutError: ``wait_timeout`` ran out. The build goes on.
        """
        deadline = NO_DEADLINE if wait_timeout is None else Deadline.for_wait(wait_timeout)
        return self._read_output(deadline)

    async def _read_output(self, deadline: Deadline) -> AsyncIterator[str]:
        progress = Progress(self._core.call_name, build_id=self.id, created=True)
        output = self._follow(deadline)

        async def more() -> str | None:
            return await anext(output, None)

        what = f"output of build {self.id}"
        while (text := await run_with_deadline(what, progress, deadline, more)) is not None:
            yield text

    async def _follow(self, deadline: Deadline) -> AsyncIterator[str]:
        # Its own copy: what reads here must not change the handle under a reader.
        build = type(self)._from_sdk(self._core, self._wire, listed=self._listed)
        seen = SeenOutput()

        async def read() -> None:
            await read_until_answered(deadline, partial(build._read, deadline))

        await read()
        delay = 0.2
        while build._wire.status == "building":
            attached = False
            try:
                async for text, dropped in builder_output(self._core, build.id, deadline):
                    attached = True
                    seen.add(text)
                    yield GAP_NOTICE + text if dropped else text
            except BeyondError as error:
                await read()
                if build._wire.status != "building":
                    break
                # The builder or its job is not there yet.
                early = error.code in ("not_found", "job_not_found", "unavailable")
                if attached or not (early or got_no_answer(error)):
                    raise
            else:
                return  # The whole output, to its end.
            await sleep(deadline.clamp(delay))
            delay = min(delay * 1.5, 2.0)
            await read()
        # The builder is done with: the rest is what was stored.
        output = build.output
        if output is None:
            if build.source == "setup" or not seen.nothing:
                msg = f"This key may not read the stored output of build {build.id}."
                raise ForbiddenError(msg)
            return
        rest = seen.unseen(output.text, truncated=output.truncated)
        if rest:
            yield rest

    async def retry(self, *, idempotency_key: str | None = None) -> AsyncBuild:
        """Build the same inputs and the same commit again, as a new build.

        A build saved from a sandbox cannot be retried: take a new snapshot instead.

        Args:
            idempotency_key: The same key returns the first new build. Left out, a new key.

        Returns:
            The new build, not yet ready.

        Raises:
            BadInputError: It was saved from a sandbox.
            ForbiddenError: This key may not read its setup commands.
        """
        await self._read(NO_DEADLINE)
        setup = self._wire.setup
        repo = self.repo
        if self.source == "sandbox":
            error = BadInputError(
                f"Build {self.id} was saved from a sandbox, so there is nothing to run again."
            )
            error.hint = "Take a new snapshot() of a sandbox instead."
            raise error
        if self.source == "setup" and setup is None:
            msg = (
                f"This key may not read the setup commands of build {self.id}, "
                "so it cannot repeat them."
            )
            raise ForbiddenError(msg)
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
            msg = f"Build {self.id} has neither a repository nor setup commands."
            raise ProtocolError(msg)
        return await start_build(
            self._core,
            self._core.call_name("build.retry"),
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
        """Stop a running build, or delete a finished one with its snapshot.

        One that is gone is not an error. If the sandboxes that use it are being deleted, this waits
        for them, for at most 60 seconds.

        Raises:
            SnapshotInUseError: A sandbox made from it stays.
            SnapshotTaggedError: It is tagged; ``tags`` says with what.
            SnapshotNotReadyError: It is being saved.
        """
        await _delete(self._core, self.id)

    @classmethod
    async def delete_by_id(cls, id: str) -> None:
        """Delete a build by its ID, without reading it first.

        It does what ``build.delete()`` does. One that is gone is not an error.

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
        """Start a build and return as soon as it exists.

        Give ``repo``, ``setup`` or both. A build is billed for the time it runs. No variables or
        secrets reach it, and the setup text is stored: put no secret in it.

        Args:
            template: The template's name. It is made if it is not there.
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
            wait_timeout: How long the request may take, in seconds or as a ``timedelta``.
                ``math.inf`` is no limit. Left out, 10 minutes.

        Returns:
            The build, not yet ready.
        """
        return await start_build(
            core := cls._client(),
            core.call_name("Build.start"),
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
        """Read a build by its ID.

        Args:
            id: The build's ID.

        Returns:
            The build.

        Raises:
            NotFoundError: There is no such build.
        """
        core = cls._client()
        return cls._from_sdk(core, await core.http.send(operations.builds_get(id)))

    @classmethod
    def list(cls, template_id: str, *, search: str | None = None) -> AsyncPager[AsyncBuild]:
        """List a template's builds, highest number first.

        Args:
            template_id: The template's ID, not its name.
            search: Text to match against the number (``31`` or ``#31``), the note, the commit's
                title, the start of the commit and a tag. Left out, every build.

        Returns:
            A pager over the builds.
        """
        core = cls._client()

        async def load(after: str | None, limit: int | None) -> Page[AsyncBuild]:
            answer = await core.http.send(
                operations.builds_list(
                    template_id=template_id, search=search, after=after, limit=limit
                )
            )
            return Page(
                tuple(AsyncBuild._from_sdk(core, item, listed=True) for item in answer.data),
                following(answer),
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
        msg = "auto_rebuild follows a repository's branch: pass repo."
        raise BadInputError(msg)
    key = str(uuid.uuid4()) if idempotency_key is None else idempotency_key
    code = None if repo is None else repo_body(repo)
    progress = Progress(core.call_name)
    repeatable = RepeatableRequest(
        call=call, idempotency_key=key, caller_chose_key=idempotency_key is not None
    )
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
        return AsyncBuild._from_sdk(
            core, await send_repeatable(progress, repeatable, deadline, send)
        )

    return await run_with_deadline(f"start of a build of {template}", progress, deadline, work)
