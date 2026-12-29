"""A linked account, as the SDK's result. No I/O."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from beyond_sdk._generated.platform import ConnectionWithLinks
from beyond_sdk._models.times import moment


@dataclass(frozen=True, slots=True, kw_only=True)
class Connection:
    """A linked account, such as GitHub.

    A fork keeps only the connection its repository is read through, and a start from a snapshot
    keeps none. Link the others again.

    Attributes:
        id: The connection's ID.
        name: Optional workspace name for sandbox creation. It may be reused after deletion.
        connector: The service it is an account of, such as ``"github"``.
        display_name: A name you will recognize the account by.
        status: Only ``"active"`` works; ``"needs_reauth"`` and ``"revoked"`` need signing in again.
            ``"unknown"`` is a status newer than this SDK.
        scopes: What the account allows it to do.
        sandbox_ids: The live sandboxes it is linked to.
        created_at: When it was linked.
    """

    id: str
    connector: str
    display_name: str
    status: Literal["active", "needs_reauth", "revoked", "unknown"]
    scopes: tuple[str, ...]
    sandbox_ids: tuple[str, ...]
    created_at: datetime
    name: str | None = None


def connection_of(wire: ConnectionWithLinks) -> Connection:
    status: Literal["active", "needs_reauth", "revoked", "unknown"]
    match wire.status:
        case "active" | "needs_reauth" | "revoked":
            status = wire.status
        case _:
            status = "unknown"
    return Connection(
        id=wire.id,
        name=wire.name,
        connector=wire.connector,
        display_name=wire.display_name,
        status=status,
        scopes=tuple(wire.scopes or ()),
        sandbox_ids=tuple(wire.sandbox_ids),
        created_at=moment(wire.created_at),
    )
