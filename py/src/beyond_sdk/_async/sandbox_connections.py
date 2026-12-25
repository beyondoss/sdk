"""The linked accounts one sandbox may use."""

from __future__ import annotations

from typing import Self

from .._connection import Connection
from .._generated import platform as operations
from .._made import SdkMade
from .connections import AsyncConnections
from .core import AsyncCore
from .pager import AsyncPager


class AsyncSandboxConnections(SdkMade):
    """The linked accounts one sandbox may use, as ``sandbox.connections``.

    A deleted sandbox lists none. Linking or unlinking twice is not an error.
    """

    _core: AsyncCore
    _id: str

    @classmethod
    def _from_sdk(cls, core: AsyncCore, sandbox_id: str) -> Self:
        made = cls.__new__(cls)
        made._core = core
        made._id = sandbox_id
        return made

    def list(self) -> AsyncPager[Connection]:
        """List the connections linked to this sandbox.

        Returns:
            A pager over the connections.
        """
        return AsyncConnections._from_sdk(self._core).list(sandbox_id=self._id)

    async def link(self, connection_id: str) -> None:
        """Let the sandbox use a connection.

        Args:
            connection_id: The connection's ID, from ``beyond.connections.list``.

        Raises:
            HostConflictError: Another linked connection covers the same host.
            NotFoundError: There is no such connection.

        Example:
            ```python
            async for connection in AsyncBeyond().connections.list():
                if connection.connector == "github" and connection.status == "active":
                    await sandbox.connections.link(connection.id)
            ```
        """
        await self._core.http.send(operations.connections_link_sandbox(connection_id, self._id))

    async def unlink(self, connection_id: str) -> None:
        """Take a connection away from the sandbox.

        Args:
            connection_id: The connection's ID.
        """
        await self._core.http.send(operations.connections_unlink_sandbox(connection_id, self._id))
