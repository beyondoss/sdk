"""What every part of one client shares."""

from __future__ import annotations

import os
from collections.abc import Callable

import httpx2

from .. import _fork
from .._generated import platform as operations
from .._seal import WireVar
from .._settings import Hidden, RequestInfo, ResponseInfo, Settings, settings
from .._spell import Spell
from .._time import Duration
from .._waiting import FOREVER, Deadline
from ..errors import NotFoundError, UnauthorizedError
from .http import AsyncHttp
from .node_keys import AsyncNodeKeys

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
        self.spell: Spell = Spell(
            default, "Async" if type(self).__name__.startswith("Async") else ""
        )
        self.http: AsyncHttp = AsyncHttp(
            settings,
            http_client=http_client,
            on_request=on_request,
            on_response=on_response,
            spell=self.spell,
        )
        self.keys: AsyncNodeKeys = AsyncNodeKeys(
            self.http, node_key=node_key, accept_new_node_key=accept_new_node_key
        )
        #: Sealed variables by idempotency key, with what they were sealed from.
        self.sealed: dict[str, tuple[str, dict[str, WireVar]]] = {}
        self.sealed_lock: _fork.Lock = _fork.Lock()
        self._default_app: str | None = None

    async def default_app(self, deadline: Deadline = FOREVER) -> str:
        """The ID of the project a sandbox lands in when ``create`` names none. Looked up once."""
        if self._default_app is None:
            try:
                app = await self.http.send(operations.apps_get(_DEFAULT_APP), deadline=deadline)
            except (NotFoundError, UnauthorizedError) as error:
                # A missing app is answered 403 ``unauthorized``, not 404.
                msg = (
                    "The default project was not found. A workspace has one once it has made a"
                    " sandbox without an app_id; or pass app_id."
                )
                raise NotFoundError(
                    msg,
                    status=error.status,
                ) from error
            self._default_app = app.id
        return self._default_app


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
