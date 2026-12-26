"""The words of the API that errors carry, and how one it does not know yet still reads. No I/O.

They are apart from ``_models``, which raises errors: ``errors`` cannot import from there.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal, TypeAlias, TypeVar

LifecycleOperation: TypeAlias = Literal[
    "pause", "resume", "restart", "resize", "delete", "stop", "outbound_push", "unknown"
]
"""A change to a sandbox that takes time."""


CountedLimit: TypeAlias = Literal["active_sandboxes", "active_apps", "volumes", "volume_gib"] | str
"""A number of yours that a ``plan_limit`` refusal counts. The API may count more: any name it
sends comes through as it is."""


BuildErrorCode: TypeAlias = Literal[
    "builder_failed",
    "sandbox_limit",
    "builder_refused",
    "checkout_failed",
    "setup_failed",
    "setup_timeout",
    "capture_failed",
    "unknown",
]
"""What made a build fail."""


#: Which rule a variable broke.
EnvVarReason: TypeAlias = Literal[
    "no_allowed_hosts",
    "hosts_on_setting",
    "in_url_on_setting",
    "bare_string",
    "key_shaped_setting",
    "secret_in_setting",
    "invalid_host",
    "from_with_fields",
    "unknown",
]
"""Which rule a variable broke."""


W = TypeVar("W", bound=str)


def known(value: str, words: Sequence[W]) -> W | None:
    """``value`` when it is one of ``words``. A caller writes ``or "unknown"`` for the rest."""
    for word in words:
        if word == value:
            return word
    return None
