"""What the examples of the docstrings take from the code around them, for ``docstrings.py``.

These are for the calls that do not use ``asyncio``.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import BinaryIO

from beyond_sdk import Beyond, PipedJob, Sandbox, Stdout, Template, Volume, VolumeMount

__all__ = [
    "UTC",
    "Beyond",
    "Sandbox",
    "Stdout",
    "Template",
    "Volume",
    "VolumeMount",
    "api_key",
    "app_id",
    "build",
    "datetime",
    "job",
    "out",
    "sandbox",
    "sandbox_id",
    "server",
    "tenant_id",
    "timedelta",
]

api_key: str = ""
app_id: str = ""
sandbox_id: str = ""
out: BinaryIO
tenant_id: str = ""
sandbox: Sandbox
job: PipedJob
build: PipedJob
server: PipedJob
