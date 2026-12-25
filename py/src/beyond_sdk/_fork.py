"""A forked child never uses its parent's connections."""

from __future__ import annotations

import os
from typing import Protocol
from weakref import WeakSet

import httpx2

#: No cap: an interrupt in sync code can leak a pool slot, and a small cap then blocks for good.
LIMITS = httpx2.Limits(max_connections=None, max_keepalive_connections=20)


class Forgets(Protocol):
    def forget(self) -> None: ...


_pools: WeakSet[Forgets] = WeakSet()
#: A parent's clients, never finalised in the child: that could speak on its sockets.
_kept: list[object] = []


def register(pool: Forgets) -> None:
    _pools.add(pool)


def keep(client: object) -> None:
    if client is not None:
        _kept.append(client)


def _forget_all() -> None:
    for pool in _pools:
        pool.forget()


if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_forget_all)
