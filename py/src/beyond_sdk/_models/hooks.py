"""What ``on_request`` and ``on_response`` are given. No I/O."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True, kw_only=True)
class RequestInfo:
    """A request that is about to be sent, as ``on_request`` sees it. It holds no credential.

    Attributes:
        method: The HTTP method.
        url: The full address, with its query.
    """

    method: str
    url: str


@dataclass(frozen=True, slots=True, kw_only=True)
class ResponseInfo:
    """An answer that came back, as ``on_response`` sees it.

    Attributes:
        method: The HTTP method of the request.
        url: The address it was sent to.
        status: The HTTP status.
        request_id: The API's ID of the request, to quote to support.
    """

    method: str
    url: str
    status: int
    request_id: str | None
