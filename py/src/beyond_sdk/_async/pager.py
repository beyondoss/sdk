"""A list: iterate every page, or read one with ``page()``."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Generic, Protocol, Self, TypeVar

from .._made import SdkMade
from .._pages import Page

T = TypeVar("T")


class AsyncLoad(Protocol[T]):
    async def __call__(self, after: str | None, limit: int | None) -> Page[T]: ...


class AsyncPager(SdkMade, Generic[T]):
    _load: AsyncLoad[T]
    _after: str | None
    _limit: int | None

    @classmethod
    def __from_sdk__(
        cls, load: AsyncLoad[T], *, after: str | None = None, limit: int | None = None
    ) -> Self:
        made = cls.__new__(cls)
        made._load = load
        made._after = after
        made._limit = limit
        return made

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


def paged(load: AsyncLoad[T]) -> AsyncPager[T]:
    """A pager over ``load``. ``AsyncPager[Item]`` gives no access to ``__from_sdk__`` at run time."""
    pager: type[AsyncPager[T]] = AsyncPager
    return pager.__from_sdk__(load)
