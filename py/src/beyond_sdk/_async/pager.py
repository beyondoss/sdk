"""A list: iterate every page, or read one with ``page()``."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Generic, Protocol, TypeVar

from .._pages import Page

T = TypeVar("T")


class AsyncLoad(Protocol[T]):
    async def __call__(self, after: str | None, limit: int | None) -> Page[T]: ...


class AsyncPager(Generic[T]):
    def __init__(
        self, load: AsyncLoad[T], *, after: str | None = None, limit: int | None = None
    ) -> None:
        self._load = load
        self._after = after
        self._limit = limit

    async def page(self, *, after: str | None = None, limit: int | None = None) -> Page[T]:
        return await self._load(
            self._after if after is None else after, self._limit if limit is None else limit
        )

    async def __aiter__(self) -> AsyncIterator[T]:
        after = self._after
        while True:
            page = await self._load(after, self._limit)
            for item in page.items:
                yield item
            after = page.next
            if after is None:
                return
