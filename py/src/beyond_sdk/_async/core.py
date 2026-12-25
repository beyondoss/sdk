"""What every part of one client shares."""

from __future__ import annotations

import os
from collections.abc import Callable

import httpx2

from beyond_sdk import _after_fork
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._async.node_keys import AsyncNodeKeys
from beyond_sdk._call_names import CallNames
from beyond_sdk._deadline import NO_DEADLINE, Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._http.settings import Settings, settings
from beyond_sdk._io_async import SharedCall
from beyond_sdk._models.hooks import RequestInfo, ResponseInfo
from beyond_sdk._models.secret import Hidden
from beyond_sdk._models.times import Duration
from beyond_sdk._sealing.seal import WireVar
from beyond_sdk.errors import NotFoundError, UnauthorizedError

#: The API's own rule: the app named ``default``, a name only it may give.
_DEFAULT_APP = "default"


class AsyncCore:
    """What one client's handles share."""

    def __init__(
        self,
        settings: Settings,
        *,
        node_key: str | None,
        accept_new_node_key: bool,
        http_client: httpx2.AsyncClient | None = None,
        on_request: Callable[[RequestInfo], None] | None = None,
        on_response: Callable[[ResponseInfo], None] | None = None,
        default: bool = False,
    ) -> None:
        #: How this client's calls are written, for a message.
        self.call_name: CallNames = CallNames(
            default, "Async" if type(self).__name__.startswith("Async") else ""
        )
        self.http: AsyncHttp = AsyncHttp(
            settings,
            http_client=http_client,
            on_request=on_request,
            on_response=on_response,
            call_name=self.call_name,
        )
        self.keys: AsyncNodeKeys = AsyncNodeKeys(
            self.http, node_key=node_key, accept_new_node_key=accept_new_node_key
        )
        #: Sealed variables by idempotency key, with what they were sealed from.
        self.sealed: dict[str, tuple[str, dict[str, WireVar]]] = {}
        self.sealed_lock: _after_fork.Lock = _after_fork.Lock()
        self._default_app: str | None = None
        self._app_lookup: SharedCall[str] = SharedCall()

    async def default_app(self, deadline: Deadline = NO_DEADLINE) -> str:
        """The ID of the project a sandbox lands in when ``create`` names none. Looked up once."""
        if self._default_app is not None:
            return self._default_app
        return await self._app_lookup.run(self._find_default_app, deadline)

    async def _find_default_app(self, deadline: Deadline) -> str:
        try:
            app = await self.http.send(operations.apps_get(_DEFAULT_APP), deadline=deadline)
        except (NotFoundError, UnauthorizedError) as error:
            # A missing app is answered 403 ``unauthorized``, not 404.
            msg = (
                "The default project was not found, or this key may not read it. A workspace has "
                "one once it has made a sandbox without an app_id; or pass app_id."
            )
            raise NotFoundError(
                msg,
                status=error.status,
            ) from error
        self._default_app = app.id  # here, as whoever asked may have given up since
        return app.id


def new_core(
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
    default: bool = False,
) -> AsyncCore:
    """A client's parts, with what was left out taken from the environment."""
    api_key = None if api_key is None else Hidden(api_key)  # for a traceback's locals
    checked = settings(
        api_key=api_key,
        base_url=base_url,
        tenant_id=tenant_id,
        max_retries=max_retries,
        request_timeout=request_timeout,
    )
    return AsyncCore(
        checked,
        node_key=os.environ.get("BEYOND_NODE_KEY") if node_key is None else node_key,
        accept_new_node_key=accept_new_node_key,
        http_client=http_client,
        on_request=on_request,
        on_response=on_response,
        default=default,
    )
