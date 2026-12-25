"""Beyond sandboxes from Python.

``Beyond().api`` reaches every operation; ``AsyncBeyond`` is the same for ``asyncio``. Every
failure is a ``BeyondError``, with a subclass per code. The request and response types are in
``beyond_sdk.api``.
"""

from . import errors
from ._async.client import AsyncBeyond
from ._async.pager import AsyncPager
from ._pages import Page
from ._settings import RequestInfo, ResponseInfo
from ._sync.client import Beyond
from ._sync.pager import Pager
from .errors import *  # noqa: F403

__all__ = ["AsyncBeyond", "AsyncPager", "Beyond", "Page", "Pager", "RequestInfo", "ResponseInfo"]
__all__ += errors.__all__
