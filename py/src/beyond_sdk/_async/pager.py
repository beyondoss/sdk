"""A list: iterate every page, or read one with ``page()``."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Generic, Protocol, Self, TypeVar

from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.pages import Page

T = TypeVar("T")


class AsyncLoad(Protocol[T]):
    """A call that reads one page of a list."""

    async def __call__(self, after: str | None, limit: int | None) -> Page[T]: ...


class AsyncPager(SDKHandle, Generic[T]):
    """A list that is read a page at a time.

    Iterate it to get every item: pages are read as they are needed. ``page`` reads one, for code
    that keeps its own place.
    """

    _load: AsyncLoad[T]
    _after: str | None
    _limit: int | None

    @classmethod
    def _from_sdk(
        cls, load: AsyncLoad[T], *, after: str | None = None, limit: int | None = None
    ) -> Self:
        pager = cls.__new__(cls)
        pager._load = load
        pager._after = after
        pager._limit = limit
        return pager

    async def page(self, *, after: str | None = None, limit: int | None = None) -> Page[T]:
        """Read one page.

        Args:
            after: The ``next`` of the page before this one. Left out, the first page.
            limit: The most items in the page. Left out, the API's default.

        Returns:
            The page. Its ``next`` is ``None`` on the last one.
        """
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
    """A pager over ``load``.

    ``AsyncPager[Item]`` gives no access to ``_from_sdk`` at run time.

    Returns:
        The pager; nothing is loaded yet.
    """
    pager: type[AsyncPager[T]] = AsyncPager
    return pager._from_sdk(load)
