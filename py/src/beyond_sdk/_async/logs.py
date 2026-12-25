"""The logs Beyond keeps, from the API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Self, overload

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._async.pager import AsyncPager
from beyond_sdk._checks import Strings, check_filter, check_list, strings
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.logs import (
    LogCalculation,
    LogCounts,
    LogSeries,
    StoredLogPage,
    StoredLogRow,
    log_row,
)
from beyond_sdk._models.pages import Order, following
from beyond_sdk._models.times import Duration, moment, rfc3339, whole_seconds
from beyond_sdk.errors import BadInputError, ProtocolError


def _subject(
    sandbox_id: str | None, app_id: str | None, service_id: str | None
) -> tuple[str | None, str | None, str | None]:
    """Exactly one of them, and not empty: the API would read an empty one as none."""
    given = [value for value in (sandbox_id, app_id, service_id) if value is not None]
    if len(given) != 1 or not given[0]:
        msg = "Name exactly one of sandbox_id, app_id and service_id."
        raise BadInputError(msg)
    return sandbox_id, app_id, service_id


def is_calculation(value: object) -> bool:
    return isinstance(value, LogCalculation)


class AsyncStoredLogPager(AsyncPager[StoredLogRow]):
    """A pager over stored lines, whose pages also say how far back the logs are kept."""

    _full: AsyncStoredLoad

    @classmethod
    def _from_stored(cls, load: AsyncStoredLoad) -> Self:
        pager = cls._from_sdk(load)
        pager._full = load
        return pager

    async def page(self, *, after: str | None = None, limit: int | None = None) -> StoredLogPage:
        """Read one page of lines.

        Args:
            after: The ``next`` of the page before this one. Left out, the first page.
            limit: The most lines in the page. Left out, the API's default.

        Returns:
            The lines, oldest first, and how far back the logs are kept.
        """
        return await self._full(after, limit)


class AsyncStoredLoad:
    """The loading of one search's pages."""

    def __init__(
        self,
        http: AsyncHttp,
        *,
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
        answer = await self._http.send(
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
        rows = [log_row(row) for row in answer.data]
        # Every page comes oldest first, and the pages newest first.
        if self._order != "oldest":
            rows.reverse()
        return StoredLogPage(
            tuple(rows),
            following(answer),
            retention=moment(answer.retention),
            clamped=answer.clamped,
        )


class AsyncStoredLogs(SDKHandle):
    """The logs that Beyond keeps, as ``beyond.logs``."""

    _http: AsyncHttp

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
        handle = cls.__new__(cls)
        handle._http = core.http
        return handle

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
        """Search the stored lines of one sandbox, app or service, a page at a time.

        Give exactly one of ``sandbox_id``, ``app_id`` and ``service_id``. Output of jobs is stored
        only on plans with log export; without it the answer is empty.

        Args:
            sandbox_id: The sandbox whose lines to read.
            app_id: The app whose lines to read.
            service_id: The service whose lines to read.
            start: The earliest moment, with a time zone. Left out, as far back as logs are kept.
            end: The moment to stop before, with a time zone. Left out, now.
            query: What a line must match, such as ``"level:error"``. Left out, every line.
            sources: Which of ``"app"``, ``"lifecycle"`` and ``"platform"``. An empty list is
                refused. Left out, all.
            execution_id: Only the lines of one run. Left out, all.
            order: ``"newest"`` or ``"oldest"`` first. Left out, newest.

        Returns:
            A pager over the lines, whose pages say how far back the logs are kept.

        Raises:
            BadInputError: None or more than one of the three subjects was given.
            InvalidQueryError: ``query`` cannot be read; ``at`` says where.

        Example:
            ```python
            day_ago = datetime.now(UTC) - timedelta(days=1)
            search = AsyncBeyond().logs.search(app_id=app_id, start=day_ago, query="level:error")
            async for row in search:
                print(row.timestamp, row.message)
            ```
        """
        if order not in ("newest", "oldest"):
            msg = "order is newest or oldest."
            raise BadInputError(msg)
        if sources is not None:
            check_filter("sources", sources)
        load = AsyncStoredLoad(
            self._http,
            subject=_subject(sandbox_id, app_id, service_id),
            start=None if start is None else rfc3339("start", start),
            end=None if end is None else rfc3339("end", end),
            query=query,
            sources=[] if sources is None else strings("sources", sources),
            execution_id=execution_id,
            order=order,
        )
        return AsyncStoredLogPager._from_stored(load)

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
        """Count the stored lines of one sandbox, app or service over time.

        Give exactly one of ``sandbox_id``, ``app_id`` and ``service_id``.

        Args:
            sandbox_id: The sandbox whose lines to count.
            app_id: The app whose lines to count.
            service_id: The service whose lines to count.
            start: The earliest moment, with a time zone.
            end: The moment to stop before, with a time zone.
            calculations: What to work out, at least one, such as ``LogCalculation("count")``.
            query: What a line must match. Left out, every line.
            breakdowns: Fields to count apart. Left out, one series for each calculation.
            granularity: The length of a bucket, in whole seconds or as a ``timedelta``. Left out,
                the API chooses.

        Returns:
            The buckets' start times and a series for each calculation and group.

        Raises:
            BadInputError: None or more than one of the three subjects was given.
            InvalidQueryError: ``query`` cannot be read; ``at`` says where.
        """
        sandbox_id, app_id, service_id = _subject(sandbox_id, app_id, service_id)
        check_list("calculations", calculations)
        if not calculations:
            msg = "calculations is empty. Ask for at least one."
            raise BadInputError(msg)
        if not all(is_calculation(each) for each in calculations):
            msg = "calculations takes LogCalculation values."
            raise BadInputError(msg)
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
        answer = await self._http.send(operations.logs_aggregate(body))
        return LogCounts(
            tuple(moment(at) for at in answer.timestamps),
            tuple(
                LogSeries(
                    _requested_calculation(
                        calculations, series.calculation.op, series.calculation.field
                    ),
                    series.group,
                    tuple(series.values),
                    series.total,
                )
                for series in answer.series
            ),
        )


def _requested_calculation(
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
    msg = f"The API's answer has a series for {op}, which was not asked for."
    raise ProtocolError(msg)
