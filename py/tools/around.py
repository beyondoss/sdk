"""What the examples of the docstrings take from the code around them, for ``docstrings.py``."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from beyond_sdk import AsyncBeyond, AsyncSandbox, AsyncTemplate, AsyncVolume, VolumeMount

__all__ = [
    "UTC",
    "AsyncBeyond",
    "AsyncSandbox",
    "AsyncTemplate",
    "AsyncVolume",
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
sandbox: AsyncSandbox
