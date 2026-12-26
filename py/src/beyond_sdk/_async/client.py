"""A configured client."""

from __future__ import annotations

from collections.abc import Callable
from types import TracebackType
from typing import Self

import httpx2

from beyond_sdk._async.api import AsyncApi
from beyond_sdk._async.builds import AsyncBuild
from beyond_sdk._async.connections import AsyncConnections
from beyond_sdk._async.core import new_core
from beyond_sdk._async.default_client import bind
from beyond_sdk._async.env_events import AsyncEnvEvents
from beyond_sdk._async.env_groups import AsyncEnvGroups
from beyond_sdk._async.limits import AsyncLimits
from beyond_sdk._async.logs import AsyncStoredLogs
from beyond_sdk._async.sandbox import AsyncSandbox
from beyond_sdk._async.snapshots import AsyncSnapshot
from beyond_sdk._async.support_requests import AsyncSupportRequests
from beyond_sdk._async.templates import AsyncTemplate
from beyond_sdk._async.volumes import AsyncVolume
from beyond_sdk._models.hooks import RequestInfo, ResponseInfo
from beyond_sdk._models.secret import Hidden
from beyond_sdk._models.times import Duration


class AsyncBeyond:
    """A client of the Beyond API, with settings of its own.

    The classes ``Sandbox``, ``Snapshot``, ``Volume``, ``Template`` and ``Build`` use a default
    client made from the environment. Make one yourself to give it settings, or to reach limits,
    logs, connections and shared variables. A handle stays on the client that made it.

    Close it with ``aclose()``, or use it in an ``async with`` block.

    Args:
        api_key: Your key. Left out, ``BEYOND_API_KEY``.
        base_url: The API's address. Plain ``http://`` is for this machine only and goes through no
            proxy. Left out, ``BEYOND_BASE_URL``, then ``https://api.beyond.dev``.
        tenant_id: The workspace to act in, when your key can use more than one. Left out, the key's
            own.
        node_key: The public key you expect secrets to be encrypted to, base64, the whole
            ``public_key`` of ``GET /v1/node-key``. No other key is used. It names no workspace, so
            pass ``tenant_id`` with it. Left out, ``BEYOND_NODE_KEY``; without that, the key and
            workspace seen first are remembered in a file under your home, for each API address and
            ``tenant_id``, and another is refused. Where no file can be kept, as in a read-only
            container, nothing checks the first answer.
        accept_new_node_key: Take a node key that differs from the remembered one. Left out, off.
        max_retries: How often a request that is safe to repeat is sent again. Left out, 2.
        request_timeout: The limit of one request, in seconds or as a ``timedelta``; ``math.inf`` is
            no limit. It does not limit a wait. Left out, 60 seconds.
        http_client: An HTTP client of your own, used as it is: the SDK never replaces or closes it.
            Do not share it with a forked process. In the sync client, Ctrl-C during a call can
            leave a lock inside it taken, so that later calls on it hang: make a new one after an
            interrupt. The SDK does that with its own.
        on_request: Called before each request. It sees no credential. Left out, nothing.
        on_response: Called after each answer. Left out, nothing.

    Attributes:
        api: Every operation of the API, typed from its specification.
        sandboxes: ``Sandbox``'s class methods, on this client.
        snapshots: ``Snapshot``'s class methods, on this client.
        volumes: ``Volume``'s class methods, on this client.
        templates: ``Template``'s class methods, on this client.
        builds: ``Build``'s class methods, on this client.
        limits: Your plan's limits.
        support_requests: Messages to Beyond's staff, such as to ask for more.
        logs: The stored logs of a sandbox, an app or a service.
        env_events: Who changed or used a variable.
        connections: Linked accounts, such as GitHub.
        env_groups: Variables shared across a project.

    Raises:
        UnauthenticatedError: There is no API key.
        BadInputError: A setting cannot be used. Proxy and certificate settings of the environment
            are read at the first call, which raises it for those.

    Certificates and proxies come from the operating system and the usual variables. The sync client
    cannot cut off a call while it blocks: its time limits bound each connect, write and read, and
    the whole between reads of a body, so a server that drips its headers can pass them.

    Example:
        ```python
        async with AsyncBeyond(tenant_id=tenant_id, request_timeout=30) as beyond:
            async with beyond.sandboxes.create() as sandbox:
                print(sandbox.id)
        ```
    """

    api: AsyncApi
    sandboxes: type[AsyncSandbox]
    snapshots: type[AsyncSnapshot]
    volumes: type[AsyncVolume]
    templates: type[AsyncTemplate]
    builds: type[AsyncBuild]
    limits: AsyncLimits
    support_requests: AsyncSupportRequests
    logs: AsyncStoredLogs
    env_events: AsyncEnvEvents
    connections: AsyncConnections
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
        self.api = AsyncApi._from_sdk(core.http)
        self.sandboxes = bind(AsyncSandbox, core)
        self.snapshots = bind(AsyncSnapshot, core)
        self.volumes = bind(AsyncVolume, core)
        self.templates = bind(AsyncTemplate, core)
        self.builds = bind(AsyncBuild, core)
        self.limits = AsyncLimits._from_sdk(core)
        self.support_requests = AsyncSupportRequests._from_sdk(core)
        self.logs = AsyncStoredLogs._from_sdk(core)
        self.env_events = AsyncEnvEvents._from_sdk(core)
        self.connections = AsyncConnections._from_sdk(core)
        self.env_groups = AsyncEnvGroups._from_sdk(core)

    async def aclose(self) -> None:
        """Close the connections of this client.

        The handles it made stop working.

        With ``asyncio``, a client keeps connections for each event loop: this closes those of the
        running loop, and the others close when their loops shut down.
        """
        await self._http.close()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        error: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.aclose()
