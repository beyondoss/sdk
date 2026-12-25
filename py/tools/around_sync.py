"""What the examples of the docstrings take from the code around them, for ``docstrings.py``.

These are for the calls that do not use ``asyncio``.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from beyond_sdk import Beyond, Sandbox, Template, Volume, VolumeMount

__all__ = [
    "UTC",
    "Beyond",
    "Sandbox",
    "Template",
    "Volume",
    "VolumeMount",
    "api_key",
    "app_id",
    "datetime",
    "sandbox",
    "sandbox_id",
    "tenant_id",
    "timedelta",
]

api_key: str = ""
app_id: str = ""
sandbox_id: str = ""
tenant_id: str = ""
sandbox: Sandbox
