"""A configured client."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from types import TracebackType
from typing import Self

import httpx2

from .._settings import Hidden, RequestInfo, ResponseInfo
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

    ``node_key`` is the whole public key you expect secrets to be encrypted to, as
    ``GET /v1/node-key`` returns it: no other is used. It names no workspace, so pass
    ``tenant_id`` with it. Without it, the key and workspace seen first are remembered in a file
    under your home, per API address and ``tenant_id``, and another is refused unless
    ``accept_new_node_key``; where no file can be kept, nothing checks the first answer.

    Settings left out come from ``BEYOND_API_KEY``, ``BEYOND_BASE_URL`` and
    ``BEYOND_NODE_KEY``. Certificates and
    proxies come from the operating system and the usual proxy variables. A given
    ``http_client`` is used as it is and left open; do not share one with a forked process.
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        tenant_id: str | None = None,
        node_key: str | None = None,
        accept_new_node_key: bool = False,
        max_retries: float = 2,
        request_timeout: float | timedelta = 60.0,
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
        #: Every operation, typed from the spec.
        self.api: AsyncApi = AsyncApi(core.http)
        #: ``AsyncSandbox``'s class methods, on this client. A handle they make stays on it.
        self.sandboxes: type[AsyncSandbox] = bound(AsyncSandbox, core)
        #: ``AsyncSnapshot``'s, likewise.
        self.snapshots: type[AsyncSnapshot] = bound(AsyncSnapshot, core)
        #: ``AsyncVolume``'s.
        self.volumes: type[AsyncVolume] = bound(AsyncVolume, core)
        #: ``AsyncTemplate``'s.
        self.templates: type[AsyncTemplate] = bound(AsyncTemplate, core)
        #: ``AsyncBuild``'s.
        self.builds: type[AsyncBuild] = bound(AsyncBuild, core)
        #: Your plan's limits.
        self.limits: AsyncLimits = AsyncLimits(core)
        #: Stored logs of a sandbox, an app or a service.
        self.logs: AsyncStoredLogs = AsyncStoredLogs(core)
        #: Who changed or used a variable.
        self.env_events: AsyncEnvEvents = AsyncEnvEvents(core)
        #: Linked accounts.
        self.connections: AsyncConnections = AsyncConnections(core)
        #: Variables shared across a project.
        self.env_groups: AsyncEnvGroups = AsyncEnvGroups(core)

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
