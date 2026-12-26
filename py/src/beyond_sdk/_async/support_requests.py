"""Messages to Beyond's staff."""

from __future__ import annotations

from typing import Never, Self

import msgspec

from beyond_sdk._async.core import AsyncCore
from beyond_sdk._async.http import AsyncHttp
from beyond_sdk._generated import platform as operations
from beyond_sdk._handle import SDKHandle
from beyond_sdk._literals import CountedLimit
from beyond_sdk._models.support import SupportRequest
from beyond_sdk.errors import ProtocolError


def _no_frames(_: bytes) -> Never:
    msg = "Support requests are not streamed."
    raise ProtocolError(msg)


class AsyncSupportRequests(SDKHandle):
    """Messages to Beyond's staff, as ``beyond.support_requests``. They answer by email.

    Use it to ask for more than a limit allows, or about a paused workspace: it works while a
    workspace is paused or has no card. The key needs ``billing.usage``.
    """

    _http: AsyncHttp

    @classmethod
    def _from_sdk(cls, core: AsyncCore) -> Self:
        handle = cls.__new__(cls)
        handle._http = core.http
        return handle

    async def create(
        self, message: str, *, limit: CountedLimit | None = None, requested: int | None = None
    ) -> SupportRequest:
        """Send a message to Beyond's staff. The same request sent twice on one day is sent once.

        Args:
            message: What you want to tell us, in plain text.
            limit: The limit you want raised. Pass a ``PlanLimitError``'s ``limit`` as it is. Left
                out, the message is not about a limit. The API refuses a name it cannot raise.
            requested: How many you want of ``limit``. Only with ``limit``. Left out, you name no
                number.

        Returns:
            Where the answer goes and what happens next.

        Raises:
            BadInputError: The API cannot take the message, the limit or the number.

        Example:
            >>> try:
            ...     await beyond.sandboxes.create()
            ... except PlanLimitError as error:
            ...     if error.limit is None:
            ...         raise
            ...     await beyond.support_requests.create("We launch soon.", limit=error.limit)
        """
        # Built here: a limit newer than the generated types must go as it is.
        fields: dict[str, str | int] = {"message": message}
        if limit is not None:
            fields["limit"] = limit
        if requested is not None:
            fields["requested"] = requested
        send: operations.Operation[operations.SupportRequest, Never] = operations.Operation(
            method="POST",
            path="/v1/support-requests",
            body=msgspec.json.encode(fields),
            answer=msgspec.json.Decoder(operations.SupportRequest).decode,
            frame=_no_frames,
        )
        found = await self._http.send(send)
        return SupportRequest(found.email, found.message)
