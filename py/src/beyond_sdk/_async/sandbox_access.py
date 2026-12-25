"""Ways into a sandbox for someone else: a preview link, a command token, an SSH certificate."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol

import msgspec

from beyond_sdk._async.sandbox_handle import AsyncHandle
from beyond_sdk._deadline import NO_DEADLINE, Deadline
from beyond_sdk._generated import platform as operations
from beyond_sdk._generated.platform import SandboxesExecTokenBody, SandboxesIssueSshCertificateBody
from beyond_sdk._http.auth import check_exec_url
from beyond_sdk._models.sandbox import ExecToken, PreviewLink, SshCertificate
from beyond_sdk._models.secret import Hidden, Secret
from beyond_sdk._models.times import Duration, moment, optional_moment, rfc3339, whole_seconds
from beyond_sdk.errors import AlreadyPublicError, BadInputError


class AsyncReachable(AsyncHandle, Protocol):
    """A handle that knows the sandbox's addresses."""

    _listed: bool
    _traffic: Secret | None
    _exec_url: str | None
    _preview_url: str | None

    def url(self, port: int | None = None) -> str | None: ...


async def preview_link(
    sandbox: AsyncReachable, port: int | None, ttl: Duration | None
) -> PreviewLink:
    """A link that opens a port in a browser."""
    seconds = None if ttl is None else whole_seconds("ttl", ttl)
    operation = operations.sandboxes_preview_token(sandbox.id, port=port, ttl_seconds=seconds)
    try:
        link = await sandbox._core.http.send(operation)
    except BadInputError as error:
        if port is None:
            raise
        await sandbox._read(NO_DEADLINE)
        ports = sandbox.state.http_ports
        if port in ports:
            raise
        published = ", ".join(map(str, ports)) if ports else "none"
        better = BadInputError(
            f"Port {port} is not published. Published: {published}.",
            status=error.status,
            request_id=error.request_id,
        )
        better.hint = f"Publish it with update(http_ports={[*ports, port]}) first."
        raise better from error
    except AlreadyPublicError:
        await sandbox._read(NO_DEADLINE)
        url = sandbox.url(port)
        if url is None:
            raise
        return PreviewLink(url=url, expires_at=None)
    return PreviewLink(url=link.url, expires_at=optional_moment(link.expires_at))


async def new_exec_token(
    sandbox: AsyncReachable, expires_at: datetime | None, deadline: Deadline = NO_DEADLINE
) -> ExecToken:
    """A command token, given out only for the sandbox's own address."""
    body = SandboxesExecTokenBody(
        expires_at=None if expires_at is None else rfc3339("expires_at", expires_at)
    )
    if sandbox._listed or sandbox._exec_url is None:
        await sandbox._read(deadline)
    minted = await sandbox._core.http.send(
        operations.sandboxes_exec_token(sandbox.id, body), deadline=deadline
    )
    token = Secret(minted.token)
    minted = msgspec.structs.replace(minted, token=Hidden(minted.token))
    url = check_exec_url(
        sandbox.id,
        minted.exec_url,
        own=sandbox._exec_url,
        preview_url=sandbox._preview_url,
        http_ports=sandbox.state.http_ports,
    )
    return ExecToken(token=token, exec_url=url, expires_at=moment(minted.expires_at))


async def sign_ssh_key(
    sandbox: AsyncHandle, public_key: str, ttl: Duration | None
) -> SshCertificate:
    """A certificate for the caller's SSH key."""
    body = SandboxesIssueSshCertificateBody(
        public_key=public_key,
        ttl_seconds=None if ttl is None else whole_seconds("ttl", ttl),
    )
    signed = await sandbox._core.http.send(
        operations.sandboxes_issue_ssh_certificate(sandbox.id, body)
    )
    return SshCertificate(
        certificate=signed.certificate,
        principal=signed.principal,
        valid_until=moment(signed.valid_until),
    )
