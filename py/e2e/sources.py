"""Bytes the SDK reads from a stream of the test's, a piece at a time."""

import asyncio
import base64
from collections.abc import Iterator
from typing import Self

from pipe import Pipe, SourceChunk


class SourceFailedError(Exception):
    """The test's stream threw. The kit throws the test its own error again."""

    def __init__(self, ref: str, message: str) -> None:
        super().__init__(message)
        self.ref = ref


class _Source:
    def __init__(self, pipe: Pipe, ref: str) -> None:
        self._pipe = pipe
        self._ref = ref
        self._over = False

    def _asked(self) -> dict[str, object]:
        return {"t": "source_pull", "s": self._ref}

    def _piece(self, chunk: object) -> bytes | None:
        assert isinstance(chunk, SourceChunk)
        if chunk.failed is not None:
            self._over = True
            raise SourceFailedError(self._ref, chunk.failed)
        self._over = chunk.end
        return None if chunk.end else base64.b64decode(chunk.data)

    def _drop(self) -> None:
        if not self._over:
            self._over = True
            self._pipe.send({"t": "source_drop", "s": self._ref})


class AsyncSource(_Source):
    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> bytes:
        if self._over:
            raise StopAsyncIteration
        try:
            piece = self._piece(await self._pipe.ask(self._ref, self._asked()))
        except asyncio.CancelledError:
            # Cancelled mid-read, a generator is over, and runs its ``finally``.
            self._drop()
            raise
        if piece is None:
            raise StopAsyncIteration
        return piece

    async def aclose(self) -> None:
        self._drop()


class BlockingSource(_Source):
    def __iter__(self) -> Iterator[bytes]:
        while not self._over:
            piece = self._piece(self._pipe.ask_blocking(self._ref, self._asked()))
            if piece is None:
                return
            yield piece

    def close(self) -> None:
        self._pipe.loop.call_soon_threadsafe(self._drop)
