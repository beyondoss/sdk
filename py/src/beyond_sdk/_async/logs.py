"""The logs Beyond keeps, from the API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Self, overload

from .._account import (
    LogCalculation,
    LogCounts,
    LogSeries,
    StoredLogPage,
    StoredLogRow,
    log_row,
)
from .._generated import platform as operations
from .._guards import Strings
from .._made import SdkMade
from .._options import check_filter, check_list, whole_seconds
from .._stored import Order, strings
from .._time import Duration, moment, rfc3339
from ..errors import BadInputError, ProtocolError
from .core import AsyncCore
from .http import AsyncHttp
from .pager import AsyncPager


def _subject(
    sandbox_id: str | None, app_id: str | None, service_id: str | None
) -> tuple[str | None, str | None, str | None]:
    """Exactly one of them, and not empty: the API would read an empty one as none."""
    given = [value for value in (sandbox_id, app_id, service_id) if value is not None]
    if len(given) != 1 or not given[0]:
        raise BadInputError("Name exactly one of sandbox_id, app_id and service_id.")
    return sandbox_id, app_id, service_id


def is_calculation(value: object) -> bool:
    return isinstance(value, LogCalculation)


class AsyncStoredLogPager(AsyncPager[StoredLogRow]):
    """A pager whose pages also say how far back the logs are kept."""

    _full: AsyncStoredLoad

    @classmethod
    def __from_stored__(cls, load: AsyncStoredLoad) -> Self:
        made = cls.__from_sdk__(load)
        made._full = load
        return made

    async def page(self, *, after: str | None = None, limit: int | None = None) -> StoredLogPage:
        return await self._full(after, limit)


class AsyncStoredLoad:
    def __init__(
        self,
        http: AsyncHttp,
        subject: tuple[str | None, str | None, str | None],
        start: str | None,
        end: str | None,
        query: str | None,
        sources: list[str],
        execution_id: str | None,
        order: Order,
    ) -> None:
        self._http = http
        self._subject = subject
        self._start = start
        self._end = end
        self._query = query
        self._sources = sources
        self._execution_id = execution_id
        self._order = order

    async def __call__(self, after: str | None, limit: int | None) -> StoredLogPage:
        sandbox_id, app_id, service_id = self._subject
        found = await self._http.send(
            operations.logs_search(
                sandbox_id=sandbox_id,
                app_id=app_id,
                service_id=service_id,
                start=self._start,
                end=self._end,
                query=self._query,
                sources=self._sources,
                execution_id=self._execution_id,
                sort_by="+timestamp" if self._order == "oldest" else "-timestamp",
                after=after,
                limit=limit,
            )
        )
        rows = [log_row(row) for row in found.data]
        # Every page comes oldest first, and the pages newest first.
        if self._order != "oldest":
            rows.reverse()
        return StoredLogPage(
            tuple(rows),
            found.next_page if found.has_more else None,
            retention=moment(found.retention),
            clamped=found.clamped,
        )


class AsyncStoredLogs(SdkMade):
    """Stored logs of a sandbox, an app or a service. They are kept for 90 days."""

    _http: AsyncHttp

    @classmethod
    def __from_sdk__(cls, core: AsyncCore) -> Self:
        made = cls.__new__(cls)
        made._http = core.http
        return made

    @overload
    def search(
        self,
        *,
        sandbox_id: str,
        start: datetime | None = None,
        end: datetime | None = None,
        query: str | None = None,
        sources: Strings | None = None,
        execution_id: str | None = None,
        order: Order = "newest",
    ) -> AsyncStoredLogPager: ...
    @overload
    def search(
        self,
        *,
        app_id: str,
        start: datetime | None = None,
        end: datetime | None = None,
        query: str | None = None,
        sources: Strings | None = None,
        execution_id: str | None = None,
        order: Order = "newest",
    ) -> AsyncStoredLogPager: ...
    @overload
    def search(
        self,
        *,
        service_id: str,
        start: datetime | None = None,
        end: datetime | None = None,
        query: str | None = None,
        sources: Strings | None = None,
        execution_id: str | None = None,
        order: Order = "newest",
    ) -> AsyncStoredLogPager: ...
    def search(
        self,
        *,
        sandbox_id: str | None = None,
        app_id: str | None = None,
        service_id: str | None = None,
        start: datetime | None = None,
        end: datetime | None = None,
        query: str | None = None,
        sources: Strings | None = None,
        execution_id: str | None = None,
        order: Order = "newest",
    ) -> AsyncStoredLogPager:
        """The stored lines of one sandbox, app or service, a page at a time.

        Name exactly one of ``sandbox_id``, ``app_id`` and ``service_id``.

        Args:
            sandbox_id: The sandbox whose lines these are.
            app_id: The app.
            service_id: The service.
            start: The earliest moment. Left out, as far back as they are kept.
            end: The moment to stop before. Left out, now.
            query: What a line must match. Left out, every line.
            sources: Which streams to read. Left out, all; an empty list is refused.
            execution_id: Only the lines of one run. Left out, all.
            order: ``"newest"`` (the default) or ``"oldest"`` first.

        Returns:
            A pager whose pages say how far back the logs are kept.
        """
        if order not in ("newest", "oldest"):
            raise BadInputError("order is newest or oldest.")
        if sources is not None:
            check_filter("sources", sources)
        load = AsyncStoredLoad(
            self._http,
            _subject(sandbox_id, app_id, service_id),
            None if start is None else rfc3339("start", start),
            None if end is None else rfc3339("end", end),
            query,
            [] if sources is None else strings("sources", sources),
            execution_id,
            order,
        )
        return AsyncStoredLogPager.__from_stored__(load)

    @overload
    async def count(
        self,
        *,
        sandbox_id: str,
        start: datetime,
        end: datetime,
        calculations: list[LogCalculation] | tuple[LogCalculation, ...],
        query: str | None = None,
        breakdowns: Strings | None = None,
        granularity: Duration | None = None,
    ) -> LogCounts: ...
    @overload
    async def count(
        self,
        *,
        app_id: str,
        start: datetime,
        end: datetime,
        calculations: list[LogCalculation] | tuple[LogCalculation, ...],
        query: str | None = None,
        breakdowns: Strings | None = None,
        granularity: Duration | None = None,
    ) -> LogCounts: ...
    @overload
    async def count(
        self,
        *,
        service_id: str,
        start: datetime,
        end: datetime,
        calculations: list[LogCalculation] | tuple[LogCalculation, ...],
        query: str | None = None,
        breakdowns: Strings | None = None,
        granularity: Duration | None = None,
    ) -> LogCounts: ...
    async def count(
        self,
        *,
        sandbox_id: str | None = None,
        app_id: str | None = None,
        service_id: str | None = None,
        start: datetime,
        end: datetime,
        calculations: list[LogCalculation] | tuple[LogCalculation, ...],
        query: str | None = None,
        breakdowns: Strings | None = None,
        granularity: Duration | None = None,
    ) -> LogCounts:
        """Counts over the stored lines of one sandbox, app or service, by time bucket.

        Name exactly one of ``sandbox_id``, ``app_id`` and ``service_id``.

        Args:
            sandbox_id: The sandbox whose lines these are.
            app_id: The app.
            service_id: The service.
            start: The earliest moment.
            end: The moment to stop before.
            calculations: What to work out, one at least.
            query: What a line must match. Left out, every line.
            breakdowns: Fields to count apart. Left out, one series for each calculation.
            granularity: The length of a bucket. Left out, the API chooses.

        Returns:
            The buckets' start times and a series for each calculation and group.
        """
        sandbox_id, app_id, service_id = _subject(sandbox_id, app_id, service_id)
        check_list("calculations", calculations)
        if not calculations:
            raise BadInputError("calculations is empty. Ask for at least one.")
        if not all(is_calculation(each) for each in calculations):
            raise BadInputError("calculations takes LogCalculation values.")
        seconds = None if granularity is None else whole_seconds("granularity", granularity)
        body = operations.LogsAggregateBody(
            sandbox_id=sandbox_id,
            app_id=app_id,
            service_id=service_id,
            start=rfc3339("start", start),
            end=rfc3339("end", end),
            granularity=seconds,
            query=query,
            calculations=[
                operations.LogCalculationInput(op=c.op, field=c.field) for c in calculations
            ],
            breakdowns=None if breakdowns is None else strings("breakdowns", breakdowns),
        )
        found = await self._http.send(operations.logs_aggregate(body))
        return LogCounts(
            tuple(moment(at) for at in found.timestamps),
            tuple(
                LogSeries(
                    _asked(calculations, series.calculation.op, series.calculation.field),
                    series.group,
                    tuple(series.values),
                    series.total,
                )
                for series in found.series
            ),
        )


def _asked(
    calculations: list[LogCalculation] | tuple[LogCalculation, ...],
    op: str,
    field: str | None,
) -> LogCalculation:
    """The calculation of a series is one the caller asked for."""
    for calculation in calculations:
        if calculation.op == op and calculation.field == field:
            return calculation
    count: Literal["count"] = "count"
    if op == count:
        return LogCalculation(count)
    raise ProtocolError(f"The API's answer has a series for {op}, which was not asked for.")
