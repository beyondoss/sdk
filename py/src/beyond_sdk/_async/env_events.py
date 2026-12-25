"""Who changed or used a variable."""

from __future__ import annotations

from typing import Self, overload

from .._account import EnvAction, EnvEvent, env_event
from .._generated import platform as operations
from .._made import SdkMade
from .._pages import Page
from ..errors import BadInputError
from .core import AsyncCore
from .http import AsyncHttp
from .pager import AsyncPager, paged


class AsyncEnvEvents(SdkMade):
    """Changes to and uses of variables, newest first. Never a value. Kept for 13 months."""

    _http: AsyncHttp

    @classmethod
    def __from_sdk__(cls, core: AsyncCore) -> Self:
        made = cls.__new__(cls)
        made._http = core.http
        return made

    @overload
    def list(self, *, group_id: str, action: EnvAction | None = None) -> AsyncPager[EnvEvent]: ...
    @overload
    def list(self, *, sandbox_id: str, action: EnvAction | None = None) -> AsyncPager[EnvEvent]: ...
    @overload
    def list(self, *, session_id: str, action: EnvAction | None = None) -> AsyncPager[EnvEvent]: ...
    def list(
        self,
        *,
        group_id: str | None = None,
        sandbox_id: str | None = None,
        session_id: str | None = None,
        action: EnvAction | None = None,
    ) -> AsyncPager[EnvEvent]:
        if sum(subject is not None for subject in (group_id, sandbox_id, session_id)) != 1:
            raise BadInputError("Name exactly one of group_id, sandbox_id and session_id.")

        async def load(after: str | None, limit: int | None) -> Page[EnvEvent]:
            found = await self._http.send(
                operations.env_events_list(
                    group_id=group_id,
                    service_id=sandbox_id,
                    session_id=session_id,
                    action=action,
                    after=after,
                    limit=limit,
                )
            )
            return Page(
                tuple(env_event(event) for event in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)
