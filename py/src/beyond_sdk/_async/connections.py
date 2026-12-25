"""Linked accounts: read them, and save a webhook secret for one."""

from __future__ import annotations

from typing import Self

from .._connection import Connection, connection_of
from .._generated import platform as operations
from .._guards import forget_frames
from .._made import SdkMade
from .._pages import Page
from ..errors import BadInputError, BeyondError
from .core import AsyncCore
from .http import AsyncHttp
from .pager import AsyncPager, paged


class AsyncConnections(SdkMade):
    _http: AsyncHttp

    @classmethod
    def __from_sdk__(cls, core: AsyncCore) -> Self:
        made = cls.__new__(cls)
        made._http = core.http
        return made

    def list(self, *, sandbox_id: str | None = None) -> AsyncPager[Connection]:
        """Your connections, newest first; with ``sandbox_id``, those linked to it."""
        # The API reads an empty filter as none, and would list every connection.
        if sandbox_id == "":
            raise BadInputError("sandbox_id is empty.")

        async def load(after: str | None, limit: int | None) -> Page[Connection]:
            found = await self._http.send(
                operations.connections_list(sandbox_id=sandbox_id, after=after, limit=limit)
            )
            return Page(
                tuple(connection_of(item) for item in found.data),
                found.next_page if found.has_more else None,
            )

        return paged(load)

    async def get(self, id: str) -> Connection:
        return connection_of(await self._http.send(operations.connections_get(id)))

    async def set_webhook_secret(self, id: str, *, secret: str) -> None:
        """Save the secret a provider signs its webhooks with, for a connection whose install
        returned an endpoint URL and no secret. Saving again replaces it (1 to 1024 characters).
        It is never returned.
        """
        failed: BeyondError | None = None
        try:
            await self._http.send(
                operations.connections_set_webhook_secret(
                    id, operations.ConnectionsSetWebhookSecretBody(secret=secret)
                )
            )
        except BeyondError as error:
            # Its frames hold the request, and so the secret.
            failed = error.with_traceback(None)
        except BaseException as error:
            forget_frames(error)  # an interrupt: likewise
            raise
        finally:
            del secret
        if failed is not None:
            raise failed
