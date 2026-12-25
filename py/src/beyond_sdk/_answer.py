"""An answer of the API as a value, or as a ``BeyondError``. No I/O."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypeVar

import msgspec

from beyond_sdk._spell import Spell
from beyond_sdk.errors import (
    ERRORS,
    BeyondError,
    BuildInProgressError,
    ConflictError,
    ForbiddenError,
    GenerationConflictError,
    InternalError,
    NotFoundError,
    PlanLimitError,
    ProtocolError,
    RateError,
    RequestTimeoutError,
    SnapshotInUseError,
    UnauthenticatedError,
    UnavailableError,
    UnknownCodeError,
    VolumeInUseError,
)

A = TypeVar("A")

_BY_STATUS: dict[int, type[BeyondError]] = {
    401: UnauthenticatedError,
    403: ForbiddenError,
    404: NotFoundError,
    429: RateError,
    503: UnavailableError,
    504: RequestTimeoutError,
}

#: The most of one answer that is read, once decompressed: far above any the API gives, and what
#: a hostile or broken server or proxy can make the program hold.
MOST_BYTES = 64 * 1024 * 1024

#: Refusals of a variable that can arrive as ``code: sentence``.
_PREFIXED = frozenset(
    {
        "allowed_hosts_invalid",
        "allowed_hosts_required",
        "env_name_reserved",
        "from_with_fields",
        "generation_conflict",
        "generation_invalid",
        "generation_required",
        "in_url_invalid",
        "key_changed",
        "refs_invalid",
        "secret_in_setting",
        "value_not_sealed",
        "would_expose",
    }
)

#: The resource a path of the API names, and how to find the right one.
_MISSING = (
    (
        r"/v1/connections/[^/]+/sandboxes/",
        "Check both IDs, with beyond.connections.list() and Sandbox.list().",
    ),
    (
        r"/v1/sandboxes/[^/]+",
        "Find the sandbox with Sandbox.list(), or create one: a deleted or expired one stays gone.",
    ),
    (
        r"/v1/snapshots/[^/]+",
        "Find the snapshot with Snapshot.list(): a deleted or expired one stays gone.",
    ),
    (
        r"/v1/volumes/[^/]+",
        "Find the volume with Volume.list(): a deleted one stays gone, as does an unnamed copy "
        "whose sandbox was deleted.",
    ),
    (r"/v1/templates/[^/]+", "Find its ID with Template.list(search=...)."),
    (r"/v1/builds/[^/]+", "List a template's builds with Build.list(template_id)."),
    (
        r"/v1/apps/[^/]+/env-groups/[^/]+",
        "List the groups with beyond.env_groups.list(), and check app_id.",
    ),
    (r"/v1/connections/[^/]+", "List the connections with beyond.connections.list()."),
)


def _record(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        return {}
    return msgspec.convert(value, dict[str, object])


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _count(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _or(value: int | None, other: object) -> int | None:
    return _count(other) if value is None else value


def _for_status(status: int) -> type[BeyondError]:
    return _BY_STATUS.get(status, InternalError if status >= 500 else ProtocolError)


def _env_code(code: str | None, message: str) -> str | None:
    """Create and fork answer ``bad_input`` or ``conflict`` and name the real code first."""
    if code not in ("bad_input", "conflict"):
        return code
    named = re.match(r"([a-z_]+): ", message)
    return named[1] if named is not None and named[1] in _PREFIXED else code


def api_error(
    status: int, data: bytes, request_id: str | None, path: str, spell: Spell
) -> BeyondError:
    """The error an answer outside 2xx stands for."""
    try:
        body: object = msgspec.json.decode(data)
    except (msgspec.DecodeError, UnicodeDecodeError, RecursionError):
        body = None
    outer = _record(body)
    fields = _record(outer["error"]) if "error" in outer else outer
    message = _text(fields.get("message")) or f"The API answered {status}."
    code = _env_code(_text(fields.get("code")), message)
    error = _build(status, code, message, fields, request_id)
    if isinstance(error, NotFoundError):
        for pattern, hint in _MISSING:
            if re.search(pattern, path):
                error.hint = hint
                break
    error.hint = spell(error.hint)
    return error


@dataclass(frozen=True, slots=True)
class _Said:
    """What the API said of a refusal, for the errors that carry more than a sentence."""

    message: str
    status: int
    request_id: str | None
    fields: dict[str, object]
    #: What ``cause`` holds.
    details: dict[str, object]


def _plan_limit(said: _Said) -> PlanLimitError:
    # Sandboxes say it beside the code, volumes in ``cause``.
    limit = _text(said.fields.get("limit"))
    return PlanLimitError(
        said.message,
        limit=_text(said.details.get("limit")) if limit is None else limit,
        max=_or(_count(said.fields.get("max")), said.details.get("max")),
        used=_or(_count(said.fields.get("used")), said.details.get("used")),
        status=said.status,
        request_id=said.request_id,
    )


def _volume_in_use(said: _Said) -> VolumeInUseError:
    return VolumeInUseError(
        said.message,
        volume_id=_text(said.details.get("volume_id")) or "",
        sandbox_id=_text(said.details.get("sandbox_id")) or "",
        status=said.status,
        request_id=said.request_id,
    )


def _conflict(said: _Said) -> ConflictError:
    volume = _text(said.details.get("volume_id"))
    taken = ConflictError(
        said.message, volume_id=volume, status=said.status, request_id=said.request_id
    )
    if volume is not None:
        taken.hint = (
            "Pick another name, or reach the volume that has this one with Volume.get(volume_id)."
        )
    return taken


def _not_found(said: _Said) -> NotFoundError:
    missing = NotFoundError(said.message, status=said.status, request_id=said.request_id)
    if _text(said.details.get("volume_id")) is not None:
        missing.hint = (
            "Find the volume with Volume.list(app_id=...), or mount by name, which makes it."
        )
    return missing


def _generation_conflict(said: _Said) -> GenerationConflictError:
    number = _text(said.details.get("next_generation"))
    following = (
        int(number)
        if number is not None and number.isdecimal() and len(number) <= 20
        else _count(said.details.get("next_generation"))
    )
    return GenerationConflictError(
        said.message, next_generation=following, status=said.status, request_id=said.request_id
    )


def _snapshot_in_use(said: _Said) -> SnapshotInUseError:
    return SnapshotInUseError(
        said.message,
        sandboxes=_count(said.details.get("sandboxes")) or 0,
        status=said.status,
        request_id=said.request_id,
    )


def _build_in_progress(said: _Said) -> BuildInProgressError:
    return BuildInProgressError(
        said.message,
        builds=_count(said.details.get("builds")) or 0,
        status=said.status,
        request_id=said.request_id,
    )


#: The errors made from more than the sentence. ``SnapshotTaggedError`` is not one: the API sends
#: only how many tags there are, and ``snapshot.delete()`` adds the names.
_WITH_FIELDS: dict[type[BeyondError], Callable[[_Said], BeyondError]] = {
    PlanLimitError: _plan_limit,
    VolumeInUseError: _volume_in_use,
    ConflictError: _conflict,
    NotFoundError: _not_found,
    GenerationConflictError: _generation_conflict,
    SnapshotInUseError: _snapshot_in_use,
    BuildInProgressError: _build_in_progress,
}


def _build(
    status: int,
    code: str | None,
    message: str,
    fields: dict[str, object],
    request_id: str | None,
) -> BeyondError:
    details = _record(fields.get("cause"))
    if code == "internal" or (code is None and _for_status(status) is InternalError):
        # Support needs it, and a printed message is what gets sent to them.
        asked = "" if request_id is None else f" Request ID: {request_id}."
        return InternalError(message + asked, status=status, request_id=request_id)
    if code is None:
        return _for_status(status)(message, status=status, request_id=request_id)
    cls = ERRORS.get(code)
    # ``unknown`` is the SDK's own word: an API that sends it is sending a code we do not know.
    if cls is None or cls is UnknownCodeError:
        return UnknownCodeError(message, api_code=code, status=status, request_id=request_id)
    make = _WITH_FIELDS.get(cls)
    if make is None:
        return cls(message, status=status, request_id=request_id)
    return make(_Said(message, status, request_id, fields, details))


def read(
    answer: Callable[[bytes], A],
    data: bytes,
    *,
    what: str,
    status: int,
    request_id: str | None,
) -> A | ProtocolError:
    """A 2xx body as its type, or why it is not one.

    The error is returned, not raised, so that no traceback holds the body.

    Returns:
        The body as ``A``, or the error to raise.
    """
    try:
        return answer(data)
    except msgspec.ValidationError as error:
        # msgspec names the field and the types, never a value.
        message = f"The API's answer is not as expected: {error}."
    except (msgspec.DecodeError, UnicodeDecodeError):
        message = f"{what} was answered with something that is not JSON."
    except RecursionError:
        message = f"{what} was answered with JSON that is nested too deeply."
    return ProtocolError(message, status=status, request_id=request_id)
