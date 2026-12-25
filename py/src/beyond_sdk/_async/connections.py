"""Linked accounts: read them, and save a webhook secret for one."""

from __future__ import annotations

from typing import Self

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._async.pager import AsyncPager, paged
from beyond_sdk._checks import drop_tracebacks
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.connections import Connection, connection_of
from beyond_sdk._models.pages import Page, following
from beyond_sdk.errors import BadInputError, BeyondError


class AsyncConnections(SDKHandle):
    """Your linked accounts, such as GitHub, as ``beyond.connections``.

    You link an account in the dashboard. Which sandboxes may use one is set with
    ``sandbox.connections``.
    """

    _http: AsyncHttp

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
        handle = cls.__new__(cls)
        handle._http = core.http
        return handle

    def list(self, *, sandbox_id: str | None = None) -> AsyncPager[Connection]:
        """List your connections, newest first.

        Args:
            sandbox_id: Only those linked to this sandbox. An empty string is refused. Left out,
                all.

        Returns:
            A pager over the connections.
        """
        # The API reads an empty filter as none, and would list every connection.
        if sandbox_id == "":
            msg = "sandbox_id is empty."
            raise BadInputError(msg)

        async def load(after: str | None, limit: int | None) -> Page[Connection]:
            answer = await self._http.send(
                operations.connections_list(sandbox_id=sandbox_id, after=after, limit=limit)
            )
            return Page(
                tuple(connection_of(item) for item in answer.data),
                following(answer),
            )

        return paged(load)

    async def get(self, id: str) -> Connection:
        """Read one connection.

        Args:
            id: The connection's ID.

        Returns:
            The connection.

        Raises:
            NotFoundError: There is no such connection.
        """
        return connection_of(await self._http.send(operations.connections_get(id)))

    async def set_webhook_secret(self, id: str, *, secret: str) -> None:
        """Save the secret a provider signs its webhooks with.

        This is for a connection whose install gave you an endpoint URL and no secret. Add that URL
        as a webhook at the provider, then save the secret the provider shows you. Saving again
        replaces it. It is never returned.

        Args:
            id: The connection's ID.
            secret: The provider's signing secret.

        Raises:
            NotFoundError: There is no such connection.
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
            drop_tracebacks(error)  # an interrupt: likewise
            raise
        finally:
            del secret
        if failed is not None:
            raise failed
