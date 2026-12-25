"""A configured client."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from types import TracebackType
from typing import Self

import httpx2

from .._settings import Hidden, RequestInfo, ResponseInfo, settings
from .api import AsyncApi
from .http import AsyncHttp


class AsyncBeyond:
    """A configured client.

    Settings left out come from ``BEYOND_API_KEY`` and ``BEYOND_BASE_URL``. Certificates and
    proxies come from the operating system and the usual proxy variables. A given
    ``http_client`` is used as it is and left open; do not share one with a forked process.
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        tenant_id: str | None = None,
        max_retries: float = 2,
        request_timeout: float | timedelta = 60.0,
        http_client: httpx2.AsyncClient | None = None,
        on_request: Callable[[RequestInfo], None] | None = None,
        on_response: Callable[[ResponseInfo], None] | None = None,
    ) -> None:
        api_key = None if api_key is None else Hidden(api_key)  # for a traceback's locals
        checked = settings(
            api_key=api_key,
            base_url=base_url,
            tenant_id=tenant_id,
            max_retries=max_retries,
            request_timeout=request_timeout,
        )
        self._http = AsyncHttp(
            checked, http_client=http_client, on_request=on_request, on_response=on_response
        )
        #: Every operation, typed from the spec.
        self.api: AsyncApi = AsyncApi(self._http)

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
