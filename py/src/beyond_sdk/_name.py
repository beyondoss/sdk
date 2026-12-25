"""The name a sandbox gets when the caller gives none."""

from hashlib import sha256

_FIRST = ("amber", "brisk", "calm", "eager", "lucid", "quiet", "swift", "bold")
_SECOND = (
    "otter",
    "heron",
    "maple",
    "comet",
    "delta",
    "falcon",
    "cedar",
    "harbor",
)


def readable_name(key: str) -> str:
    """A readable name, the same for the same idempotency key.

    Running a program again with its key sends the same request. Not with
    `env_vars`: they are encrypted afresh in each process.

    Returns:
        The name.
    """
    # A lone surrogate hashes as U+FFFD, as it does in TypeScript.
    text = key.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
    digest = sha256(text.encode()).digest()
    first = _FIRST[digest[0] % len(_FIRST)]
    second = _SECOND[digest[1] % len(_SECOND)]
    return f"{first}-{second}-{digest[2:6].hex()}"
