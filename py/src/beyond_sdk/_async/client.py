"""A configured client."""

from __future__ import annotations

from collections.abc import Callable
from types import TracebackType
from typing import Self

import httpx2

from .._settings import Hidden, RequestInfo, ResponseInfo
from .._time import Duration
from .api import AsyncApi
from .builds import AsyncBuild
from .connections import AsyncConnections
from .core import new_core
from .default import bound
from .env_events import AsyncEnvEvents
from .env_groups import AsyncEnvGroups
from .limits import AsyncLimits
from .logs import AsyncStoredLogs
from .sandbox import AsyncSandbox
from .snapshots import AsyncSnapshot
from .templates import AsyncTemplate
from .volumes import AsyncVolume


class AsyncBeyond:
    """A configured client.

    ``AsyncBeyond(...)`` takes every setting by keyword.

    Args:
        api_key: Your key. Left out, ``BEYOND_API_KEY``.
        base_url: The API's address. Left out, ``BEYOND_BASE_URL``, then Beyond's. Plain
            ``http://`` is for this machine only, and goes through no proxy.
        tenant_id: The workspace to act in. Left out, the key's own.
        node_key: The whole public key you expect secrets to be encrypted to, as
            ``GET /v1/node-key`` returns it: no other is used. It names no workspace, so pass
            ``tenant_id`` with it. Left out, ``BEYOND_NODE_KEY``; else the key and workspace seen
            first are remembered in a file under your home, per API address and ``tenant_id``,
            and another is refused. Where no file can be kept, nothing checks the first answer.
        accept_new_node_key: Take a node key that differs from the remembered one.
        max_retries: How often a request that is safe to repeat is sent again. 2 left out.
        request_timeout: The limit of one request, ``math.inf`` for none. 60 seconds left out.
        http_client: A client of your own, used as it is: the SDK never replaces or closes it.
            Do not share one with a forked process. In the sync client, Ctrl-C during a call can
            leave a lock inside your client taken, so that later calls on it hang and closing it
            blocks: after an interrupt, make a new one. The SDK does that with its own.
        on_request: Called before each request.
        on_response: Called after each answer.

    Raises:
        UnauthenticatedError: There is no API key.

    Certificates and proxies come from the operating system and the usual variables; a setting
    there that cannot be used is a ``BadInputError`` at the first call. The sync client cannot cut
    off a call while it blocks: its time limits bound each connect, write and read, and the whole
    between reads of a body, so a server that drips its headers can pass them.
    """

    #: Every operation, typed from the spec.
    api: AsyncApi
    #: ``AsyncSandbox``'s class methods, on this client. A handle they make stays on it.
    sandboxes: type[AsyncSandbox]
    #: ``AsyncSnapshot``'s, likewise.
    snapshots: type[AsyncSnapshot]
    #: ``AsyncVolume``'s.
    volumes: type[AsyncVolume]
    #: ``AsyncTemplate``'s.
    templates: type[AsyncTemplate]
    #: ``AsyncBuild``'s.
    builds: type[AsyncBuild]
    #: Your plan's limits.
    limits: AsyncLimits
    #: Stored logs of a sandbox, an app or a service.
    logs: AsyncStoredLogs
    #: Who changed or used a variable.
    env_events: AsyncEnvEvents
    #: Linked accounts.
    connections: AsyncConnections
    #: Variables shared across a project.
    env_groups: AsyncEnvGroups

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        tenant_id: str | None = None,
        node_key: str | None = None,
        accept_new_node_key: bool = False,
        max_retries: int = 2,
        request_timeout: Duration = 60.0,
        http_client: httpx2.AsyncClient | None = None,
        on_request: Callable[[RequestInfo], None] | None = None,
        on_response: Callable[[ResponseInfo], None] | None = None,
    ) -> None:
        api_key = None if api_key is None else Hidden(api_key)  # for a traceback's locals
        core = new_core(
            api_key=api_key,
            base_url=base_url,
            tenant_id=tenant_id,
            node_key=node_key,
            accept_new_node_key=accept_new_node_key,
            max_retries=max_retries,
            request_timeout=request_timeout,
            http_client=http_client,
            on_request=on_request,
            on_response=on_response,
        )
        self._http = core.http
        self.api = AsyncApi.__from_sdk__(core.http)
        self.sandboxes = bound(AsyncSandbox, core)
        self.snapshots = bound(AsyncSnapshot, core)
        self.volumes = bound(AsyncVolume, core)
        self.templates = bound(AsyncTemplate, core)
        self.builds = bound(AsyncBuild, core)
        self.limits = AsyncLimits.__from_sdk__(core)
        self.logs = AsyncStoredLogs.__from_sdk__(core)
        self.env_events = AsyncEnvEvents.__from_sdk__(core)
        self.connections = AsyncConnections.__from_sdk__(core)
        self.env_groups = AsyncEnvGroups.__from_sdk__(core)

    async def aclose(self) -> None:
        await self._http.close()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.aclose()
