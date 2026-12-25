"""One sandbox's client of ``beyond-execd``, and its errors as ours.

What runs inside a sandbox goes through ``engine``: commands and files here, and in the same way
what is added later.
"""

from __future__ import annotations

import contextlib
from collections.abc import AsyncGenerator, AsyncIterator, Generator
from typing import Generic, Self, TypeVar

import beyond_execd as execd

from beyond_sdk._async.front import AsyncApiFront
from beyond_sdk._async.sandbox_access import AsyncReachable
from beyond_sdk._engine_errors import ErrorContext, translate

T = TypeVar("T")


class AsyncGuest:
    """The inside of one sandbox. Making it sends nothing."""

    def __init__(self, sandbox: AsyncReachable) -> None:
        self.id: str = sandbox.id
        self.front: AsyncApiFront = AsyncApiFront(sandbox)
        self._http = sandbox._core.http
        self.engine: execd.AsyncSandbox = execd.AsyncSandbox.behind(
            self.front,
            sandbox_id=sandbox.id,
            on_request=self._tell_request,
            on_response=self._tell_response,
        )

    def _tell_request(self, attempt: execd.Attempt) -> None:
        self._http.tell_request(attempt.method, self._url_of(attempt))

    def _tell_response(self, attempt: execd.Attempt, status: int) -> None:
        self._http.tell_response(attempt.method, self._url_of(attempt), status, None)

    def _url_of(self, attempt: execd.Attempt) -> str:
        return (self.front.url or "").rstrip("/") + attempt.path

    def error_context(self) -> ErrorContext:
        """What an error's message is told about the sandbox."""
        return ErrorContext(self.id, self.front.url)

    @contextlib.asynccontextmanager
    async def translating(self) -> AsyncGenerator[None, None]:
        """Raises what the engine raises in the block as ours.

        Yields:
            Nothing.
        """
        try:
            yield
        except execd.ExecdError as error:
            raise translate(error, self.error_context()) from error

    @contextlib.contextmanager
    def translating_now(self) -> Generator[None, None, None]:
        """``translating``, for a block that sends nothing.

        Yields:
            Nothing.
        """
        try:
            yield
        except execd.ExecdError as error:
            raise translate(error, self.error_context()) from error


class AsyncTranslated(Generic[T]):
    """What arrives from the engine, iterated once, with its errors as ours."""

    def __init__(self, source: AsyncIterator[T], guest: AsyncGuest) -> None:
        self._source = source
        self._guest = guest

    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> T:
        async with self._guest.translating():
            return await anext(self._source)
