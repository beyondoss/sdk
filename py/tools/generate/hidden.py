"""Which fields of the API's types hold a secret, so that printing one does not show it.

A field that looks as if it might must be listed here, secret or not, or the generator stops.
"""

from __future__ import annotations

import re

#: Words of a field's name, or of its description, that make it look like one.
_NAMES = frozenset(
    {
        "auth",
        "authorization",
        "authorize",
        "cert",
        "certificate",
        "cookie",
        "credential",
        "credentials",
        "device",
        "dsn",
        "grant",
        "key",
        "keys",
        "passphrase",
        "password",
        "private",
        "secret",
        "signature",
        "signing",
        "token",
        "tokens",
        "uri",
        "url",
        "value",
    }
)
_SAYS = re.compile(r"password|secret|bearer token|signed url", re.IGNORECASE)

#: ``Class.field`` as generated, with the API's spelling of the field. True: hidden.
FIELDS: dict[str, bool] = {
    "APIKeyWithKey.key": True,
    "BillingPortalSession.return_url": False,
    "BillingStop.url": True,
    "BillingUsageSummary.label_keys": False,
    "BillingPortalSession.url": True,
    "BuildRepo.url": False,
    "BuildRepoInput.url": False,
    "BuildsCreateBody.setup": False,
    "CheckFlagResult.value": False,
    "Cloud.manage_url": False,
    "Cloud.problem_url": False,
    "CloudApprove.approve_url": True,
    "CodeHostProvider.auth": False,
    "ConnectionsSetWebhookSecretBody.secret": True,
    "DomainDNSRecord.value": False,
    "EnvEvent.allowed_hosts": False,
    "EnvEvent.host": False,
    "EnvEvent.key": False,
    "EnvGroupUser.keys": False,  # Names of variables the sandbox uses.
    "EnvEvent.reason": False,
    "EnvFailure.url": False,
    "EnvGroupsSetVarBody.value": False,
    "EnvVarMeta.allowed_hosts": False,
    "EnvVarsResult.warnings": False,
    "EnvWarning.key": False,
    "Failure.url": False,
    "InstallIntegrationResult.authorize_url": True,
    "InstallIntegrationResult.endpoint_url": True,
    "Invoice.hosted_invoice_url": True,
    "Integration.auth": False,
    "Frame.key": False,
    "IntegrationsInstallBody.auth_method": False,
    "IntegrationsInstallBody.secret_value": True,
    "NodeKey.key_id": False,
    "NodeKey.public_key": False,
    "OutboundBrokered.status": False,  # Installation outcome only.
    "NotificationChannel.url": True,
    "NotificationChannelCreated.signing_secret": True,
    "NotificationChannelCreated.url": True,
    "NotificationChannelsCreateBody.url": True,
    "NotificationChannelsCreateBody.webhook_url": True,
    "NotificationChannelsUpdateBody.url": True,
    "NotificationChannelsUpdateBody.webhook_url": True,
    "OAuthDeviceAuthorizationResponse.device_code": True,
    "OAuthDeviceAuthorizationResponse.verification_uri": False,
    "OAuthDeviceAuthorizationResponse.verification_uri_complete": False,
    "OneTimePassword.expires_at": False,
    "OneTimePassword.id": False,
    "OutboundBrokered.connection_id": False,
    "OutboundBrokered.hosts": False,
    "OutboundBrokered.name": False,
    "OutboundBrokered.source": False,
    "OutboundState.brokered": False,
    "ProviderToken.access_token": True,
    "ProviderToken.token_type": False,
    "SSHCertificateResult.certificate": True,
    "SandboxForbidden.url": False,
    "SandboxDetail.exec_url": False,
    "SandboxDetail.preview_url": False,
    "SandboxDetail.traffic_access_token": True,
    "SandboxExecToken.exec_url": False,
    "SandboxExecToken.token": True,
    "SandboxFailure.url": False,
    "SandboxPreviewToken.url": True,
    "SandboxRepo.url": False,
    "SandboxRepoInput.url": False,
    "SandboxesIssueSshCertificateBody.public_key": False,
    "SandboxesSetEnvBody.value": False,
    "SealedEnvVar.allowed_hosts": False,
    "SealedEnvVar.key_id": False,
    "Session.token": True,
    "SnapshotFailure.url": False,
    "SsoDomain.record_value": False,
    "SsoSetup.callback_url": False,
    "StripePublishableKey.key": False,
    "StripeSetupIntent.client_secret": True,
    "TemplateAutoRebuild.url": False,
}

_judged: set[str] = set()


def hidden(name: str, key: str, words: str, description: str) -> bool:
    """Whether the field ``key`` of the class ``name`` is hidden. ``words`` is its name split."""
    looks = not _NAMES.isdisjoint(words.split("_")) or _SAYS.search(description) is not None
    field = f"{name}.{key}"
    if field not in FIELDS:
        if looks:
            msg = (
                f"{field} looks as if it could hold a secret: say in tools/generate/hidden.py"
                " whether it does."
            )
            raise ValueError(msg)
        return False
    _judged.add(field)
    return FIELDS[field]


def stale() -> list[str]:
    """Listed fields that no spec has any more."""
    return sorted(set(FIELDS) - _judged)
