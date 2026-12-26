"""The limits of your plan."""

from __future__ import annotations

from typing import Never, Self

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._models.limits import Limit, LimitName, limit_of
from beyond_sdk.errors import ProtocolError


class _Flags(msgspec.Struct):
    """Read as maps, so that a limit newer than this SDK is kept."""

    flags: dict[str, int | bool | str]
    used: dict[str, int]


def _no_frames(_: bytes) -> Never:
    msg = "The limits are not streamed."
    raise ProtocolError(msg)


_LIST: operations.Operation[_Flags, Never] = operations.Operation(
    method="GET",
    path="/v1/flags",
    answer=msgspec.json.Decoder(_Flags).decode,
    frame=_no_frames,
)


def _limit_from_flag(flag: operations.CheckFlagResult) -> Limit:
    return limit_of(
        flag.name,
        value=flag.value,
        used=flag.used,
        remaining=flag.remaining,
    )


class AsyncLimits(SDKHandle):
    """Your plan's limits, as ``beyond.limits``.

    To ask for more, use ``beyond.support_requests.create``.
    """

    _http: AsyncHttp

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
        handle = cls.__new__(cls)
        handle._http = core.http
        return handle

    async def list(self) -> tuple[Limit, ...]:
        """Read every limit of your plan.

        Returns:
            The limits, with what is used where the API counts it.
        """
        found = await self._http.send(_LIST)
        return tuple(
            limit_of(name, value=value, used=found.used.get(name))
            for name, value in found.flags.items()
        )

    async def get(self, name: LimitName) -> Limit:
        """Read one limit.

        Args:
            name: Which limit.

        Returns:
            Its value and what is used.
        """
        return _limit_from_flag(await self._http.send(operations.tenants_check_flag(name)))
