"""Who changed or used a variable."""

from __future__ import annotations

from typing import Self, overload

from beyond_sdk._account import EnvAction, EnvEvent, env_event
from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._generated import platform as operations
from beyond_sdk._made import SdkMade
from beyond_sdk._pages import Page, following
from beyond_sdk.errors import BadInputError


class AsyncEnvEvents(SdkMade):
    """The history of changes to and uses of variables, as ``beyond.env_events``.

    It never holds a value. It is kept for 13 months.
    """

    _http: AsyncHttp

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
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
        """List what happened to variables, newest first.

        Give exactly one of ``group_id``, ``sandbox_id`` and ``session_id``.

        Args:
            group_id: The events of this shared group's variables.
            sandbox_id: The events of this sandbox's variables.
            session_id: The events of this agent session's variables.
            action: Only this kind of event. Left out, every kind.

        Returns:
            A pager over the events.

        Raises:
            BadInputError: None or more than one of the three was given.
        """
        if sum(subject is not None for subject in (group_id, sandbox_id, session_id)) != 1:
            msg = "Name exactly one of group_id, sandbox_id and session_id."
            raise BadInputError(msg)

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
                following(found),
            )

        return paged(load)
