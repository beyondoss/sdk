"""The limits of your plan."""

from __future__ import annotations

from typing import Never, Self

import msgspec

from .._account import Limit, LimitName, limit
from .._generated import platform as operations
from .._made import SdkMade
from ..errors import ProtocolError
from .core import AsyncCore
from .http import AsyncHttp


class _Flags(msgspec.Struct):
    """Read as maps, so that a limit newer than this SDK is kept."""

    flags: dict[str, int | bool | str]
    used: dict[str, int]


def _no_frames(data: bytes) -> Never:
    raise ProtocolError("The limits are not streamed.")


_LIST: operations.Operation[_Flags, Never] = operations.Operation(
    method="GET",
    path="/v1/flags",
    answer=msgspec.json.Decoder(_Flags).decode,
    frame=_no_frames,
)


def _one(found: operations.CheckFlagResult) -> Limit:
    return limit(found.name, found.value, found.used, found.remaining, found.bypass_cost)


class AsyncLimits(SdkMade):
    """Your plan's limits. Only ``increase`` spends money, and nothing calls it for you."""

    _http: AsyncHttp

    @classmethod
    def __from_sdk__(cls, core: AsyncCore) -> Self:
        made = cls.__new__(cls)
        made._http = core.http
        return made

    async def list(self) -> tuple[Limit, ...]:
        found = await self._http.send(_LIST)
        return tuple(
            limit(name, value, found.used.get(name)) for name, value in found.flags.items()
        )

    async def get(self, name: LimitName) -> Limit:
        return _one(await self._http.send(operations.tenants_check_flag(name)))

    async def increase(self, name: LimitName, *, idempotency_key: str) -> Limit:
        """Raise by one. Uses credits first, then charges the payment method. It needs your own
        key, so running it again never charges twice.
        """
        body = operations.TenantsIncreaseLimitBody(idempotency_key=idempotency_key)
        return _one(await self._http.send(operations.tenants_increase_limit(name, body)))
