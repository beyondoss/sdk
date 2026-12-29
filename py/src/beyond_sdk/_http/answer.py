"""An answer of the API as a value, or as a ``BeyondError``. No I/O."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypeVar

import msgspec

from beyond_sdk._call_names import CallNames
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
MAX_ANSWER_BYTES = 64 * 1024 * 1024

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


def _as_dict(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        return {}
    return msgspec.convert(value, dict[str, object])


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _count(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _class_for_status(status: int) -> type[BeyondError]:
    return _BY_STATUS.get(status, InternalError if status >= 500 else ProtocolError)


def _env_code(code: str | None, message: str) -> str | None:
    """Create and fork answer ``bad_input`` or ``conflict`` and name the real code first."""
    if code not in ("bad_input", "conflict"):
        return code
    named = re.match(r"([a-z_]+): ", message)
    return named[1] if named is not None and named[1] in _PREFIXED else code


def api_error(
    status: int, data: bytes, request_id: str | None, path: str, call_name: CallNames
) -> BeyondError:
    """The error an answer outside 2xx stands for."""
    try:
        body: object = msgspec.json.decode(data)
    except (msgspec.DecodeError, UnicodeDecodeError, RecursionError):
        body = None
    outer = _as_dict(body)
    fields = _as_dict(outer["error"]) if "error" in outer else outer
    message = _text(fields.get("message")) or f"The API answered {status}."
    code = _env_code(_text(fields.get("code")), message)
    error = _make_error(status, code, message, fields, request_id)
    if isinstance(error, NotFoundError):
        for pattern, hint in _MISSING:
            if re.search(pattern, path):
                error.hint = hint
                break
    error.hint = call_name(error.hint)
    return error


@dataclass(frozen=True, slots=True)
class _Refusal:
    """What the API said of a refusal, for the errors that carry more than a sentence."""

    message: str
    status: int
    request_id: str | None
    fields: dict[str, object]
    #: What ``cause`` holds.
    details: dict[str, object]


def _plan_limit(refusal: _Refusal) -> PlanLimitError:
    return PlanLimitError(
        refusal.message,
        limit=_text(refusal.details.get("limit")),
        max=_count(refusal.details.get("max")),
        used=_count(refusal.details.get("used")),
        pay_cents=_count(refusal.details.get("pay_cents")),
        next_max=_count(refusal.details.get("next_max")),
        status=refusal.status,
        request_id=refusal.request_id,
    )


def _volume_in_use(refusal: _Refusal) -> VolumeInUseError:
    return VolumeInUseError(
        refusal.message,
        volume_id=_text(refusal.details.get("volume_id")) or "",
        sandbox_id=_text(refusal.details.get("sandbox_id")) or "",
        status=refusal.status,
        request_id=refusal.request_id,
    )


def _conflict(refusal: _Refusal) -> ConflictError:
    connection = _text(refusal.details.get("connection_id"))
    if connection is not None:
        issue = ConflictError(
            f"{refusal.message} Connection {connection}.",
            connection_id=connection,
            status=refusal.status,
            request_id=refusal.request_id,
        )
        issue.hint = "Check the connection and its cloud trust policy before creating again."
        return issue
    volume = _text(refusal.details.get("volume_id"))
    taken = ConflictError(
        refusal.message, volume_id=volume, status=refusal.status, request_id=refusal.request_id
    )
    if volume is not None:
        taken.hint = (
            "Pick another name, or reach the volume that has this one with Volume.get(volume_id)."
        )
    return taken


def _not_found(refusal: _Refusal) -> NotFoundError:
    missing = NotFoundError(refusal.message, status=refusal.status, request_id=refusal.request_id)
    volume = _text(refusal.details.get("volume_id"))
    if volume is not None:
        missing.hint = (
            f"Volume {volume} is not in this app. Find it with Volume.list(app_id=...), or mount "
            "by name, which makes it."
        )
    return missing


def _generation_conflict(refusal: _Refusal) -> GenerationConflictError:
    number = _text(refusal.details.get("next_generation"))
    following = (
        int(number)
        if number is not None and number.isdecimal() and len(number) <= 20
        else _count(refusal.details.get("next_generation"))
    )
    return GenerationConflictError(
        refusal.message,
        next_generation=following,
        status=refusal.status,
        request_id=refusal.request_id,
    )


def _snapshot_in_use(refusal: _Refusal) -> SnapshotInUseError:
    return SnapshotInUseError(
        refusal.message,
        sandboxes=_count(refusal.details.get("sandboxes")) or 0,
        status=refusal.status,
        request_id=refusal.request_id,
    )


def _build_in_progress(refusal: _Refusal) -> BuildInProgressError:
    return BuildInProgressError(
        refusal.message,
        builds=_count(refusal.details.get("builds")) or 0,
        status=refusal.status,
        request_id=refusal.request_id,
    )


#: The errors made from more than the sentence. ``SnapshotTaggedError`` is not one: the API sends
#: only how many tags there are, and ``snapshot.delete()`` adds the names.
_WITH_FIELDS: dict[type[BeyondError], Callable[[_Refusal], BeyondError]] = {
    PlanLimitError: _plan_limit,
    VolumeInUseError: _volume_in_use,
    ConflictError: _conflict,
    NotFoundError: _not_found,
    GenerationConflictError: _generation_conflict,
    SnapshotInUseError: _snapshot_in_use,
    BuildInProgressError: _build_in_progress,
}


def _make_error(
    status: int,
    code: str | None,
    message: str,
    fields: dict[str, object],
    request_id: str | None,
) -> BeyondError:
    details = _as_dict(fields.get("cause"))
    if code == "internal" or (code is None and _class_for_status(status) is InternalError):
        # Support needs it, and a printed message is what gets sent to them.
        asked = "" if request_id is None else f" Request ID: {request_id}."
        return InternalError(message + asked, status=status, request_id=request_id)
    if code is None:
        return _class_for_status(status)(message, status=status, request_id=request_id)
    cls = ERRORS.get(code)
    # ``unknown`` is the SDK's own word: an API that sends it is sending a code we do not know.
    if cls is None or cls is UnknownCodeError:
        return UnknownCodeError(message, api_code=code, status=status, request_id=request_id)
    make = _WITH_FIELDS.get(cls)
    if make is None:
        return cls(message, status=status, request_id=request_id)
    return make(_Refusal(message, status, request_id, fields, details))


def decode_body(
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
