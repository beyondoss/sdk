"""A volume to mount in a new sandbox. No I/O."""

from __future__ import annotations

from typing import Final, TypeAlias, TypedDict, final

from beyond_sdk._checks import is_list, known_fields, reject
from beyond_sdk._generated.platform import SandboxVolumeInput


@final
class VolumeByName(TypedDict):
    """A volume to mount, by name. It is made if the project has none of that name.

    Attributes:
        name: The volume's name.
        path: Where to mount it: absolute, not ``/``, and not under ``/proc``, ``/sys``, ``/dev`` or
            ``/run``.
    """

    name: str
    path: str


@final
class VolumeById(TypedDict):
    """A volume to mount, by ID. It never makes one.

    Attributes:
        volume_id: The volume's ID.
        path: Where to mount it: absolute, not ``/``, and not under ``/proc``, ``/sys``, ``/dev`` or
            ``/run``.
    """

    volume_id: str
    path: str


#: A volume to mount. ``path`` is absolute, not ``/`` and not under /proc, /sys, /dev or /run. No
#: two volumes go at one path, or one inside another.
VolumeMount: TypeAlias = VolumeByName | VolumeById
"""A volume to mount. No two go at one path, or one inside another."""


VolumeMounts: TypeAlias = list[VolumeMount] | tuple[VolumeMount, ...]
"""A list or tuple of volumes to mount."""


def _text(what: str, value: object) -> str:
    if not isinstance(value, str):
        reject(f"{what} must be a string.")
    return value


_SYSTEM: Final = ("/proc", "/sys", "/dev", "/run")


def _within(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder + "/")


def volume_inputs(volumes: object) -> list[SandboxVolumeInput]:
    """Only what the API's document states is refused here. The API judges the rest."""
    if not is_list(volumes):
        reject("volumes must be a list.")
    mounts: list[SandboxVolumeInput] = []
    for index, mount in enumerate(volumes):
        at = f"volumes[{index}]"
        fields = known_fields(at, mount, ("name", "volume_id", "path"))
        keys = [key for key in ("name", "volume_id") if fields.get(key) is not None]
        if len(keys) != 1 or not isinstance(fields[keys[0]], str):
            reject(f"{at} takes exactly one of name and volume_id, as a string.")
        path = fields.get("path")
        if (
            not isinstance(path, str)
            or not path.startswith("/")
            or path == "/"
            or any(_within(path, folder) for folder in _SYSTEM)
        ):
            reject(f"{at}.path must be an absolute path, not / and not under {', '.join(_SYSTEM)}.")
        if any(_within(path, other.path) or _within(other.path, path) for other in mounts):
            reject(f"{at}.path: no two volumes can be at one path or one inside another.")
        source = _text(at, fields[keys[0]])
        mounts.append(
            SandboxVolumeInput(path=path, name=source)
            if keys[0] == "name"
            else SandboxVolumeInput(path=path, volume_id=source)
        )
    return mounts
