"""The node key of one client: fetched once, checked, and remembered on this machine."""

from __future__ import annotations

import httpx2
import msgspec

from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._deadline import NO_DEADLINE, Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._io_async import LoopLock
from beyond_sdk._sealing import pin_file
from beyond_sdk._sealing.node_key import (
    Pin,
    check_answer,
    check_expected,
    check_pin,
    expected_key,
    pin_address,
    pin_path,
    write_needed,
)
from beyond_sdk._sealing.seal import NodeKey
from beyond_sdk.errors import RequestTimeoutError


class AsyncNodeKeys:
    """The key one client encrypts secrets to, fetched and checked."""

    def __init__(self, http: AsyncHttp, *, node_key: str | None, accept_new_node_key: bool) -> None:
        self._http = http
        self._node_key = node_key
        self._accept = accept_new_node_key
        #: What this client accepted, for where no file can be kept.
        self._seen: Pin | None = None
        self._key: NodeKey | None = None
        self._gate = LoopLock()

    async def get(self, deadline: Deadline = NO_DEADLINE) -> NodeKey:
        """The checked key. Fetched once, then kept until ``forget()``."""
        async with self._gate(deadline.left) as entered:
            if not entered:
                msg = "No time was left for the node key."
                raise RequestTimeoutError(msg)
            if self._key is None:
                self._key = await self._fetch(deadline)
            return self._key

    def forget(self) -> None:
        """The API said the key is stale: fetch it, and check it, again."""
        self._key = None

    async def _fetch(self, deadline: Deadline) -> NodeKey:
        expected = expected_key(self._node_key)
        answer = await self._http.send(operations.node_keys_get(), deadline=deadline)
        tenant_id = self._http.tenant_id
        key, offered = check_answer(msgspec.to_builtins(answer), tenant_id)
        if expected is None:
            self._check(offered, tenant_id)
        else:
            check_expected(expected, offered, tenant_id)
        return key

    def _check(self, offered: Pin, tenant_id: str | None) -> None:
        # The address as TypeScript spells it, so that both find one file.
        address = pin_address(str(httpx2.URL(self._http.base_url)).rstrip("/"))
        home_directory = pin_file.home_directory()
        path = None if home_directory is None else pin_path(home_directory, address, tenant_id)
        known: Pin | None = None
        if path is not None:
            known = pin_file.read_pin(path)
            write = write_needed(known, self._seen, offered, accept=self._accept)
            if write is not None:
                known = pin_file.write_pin(path, offered, replace=write == "replace")
        self._seen = check_pin(known, self._seen, offered, accept=self._accept, tenant_id=tenant_id)
