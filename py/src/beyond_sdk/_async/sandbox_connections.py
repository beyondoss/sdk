"""The linked accounts one sandbox may use."""

from __future__ import annotations

from .._connection import Connection
from .._generated import platform as operations
from .connections import AsyncConnections
from .core import AsyncCore
from .pager import AsyncPager


class AsyncSandboxConnections:
    """The connections one sandbox may use. A deleted sandbox lists none. Linking or unlinking
    twice is not an error.
    """

    def __init__(self, core: AsyncCore, sandbox_id: str) -> None:
        self._core = core
        self._id = sandbox_id

    def list(self) -> AsyncPager[Connection]:
        """The connections linked to this sandbox."""
        return AsyncConnections(self._core).list(sandbox_id=self._id)

    async def link(self, connection_id: str) -> None:
        """Lets the sandbox use a connection. ``HostConflictError``: another linked connection
        covers the same host.
        """
        await self._core.http.send(operations.connections_link_sandbox(connection_id, self._id))

    async def unlink(self, connection_id: str) -> None:
        await self._core.http.send(operations.connections_unlink_sandbox(connection_id, self._id))
