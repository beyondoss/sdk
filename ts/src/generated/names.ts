// Generated from specs/platform.json and specs/coverage.json by
// `mise run generate:types`. Do not edit.

import type { paths } from "./platform.js";

type Json<T> = T extends { content: { "application/json": infer Body } } ? Body
  : never;

export type CreateVolumeRequest = Json<
  NonNullable<paths["/v1/volumes"]["post"]["requestBody"]>
>;
export type CreateVolumeResponse = Json<
  paths["/v1/volumes"]["post"]["responses"][200 | 201]
>;
export type ListVolumesQuery = NonNullable<
  paths["/v1/volumes"]["get"]["parameters"]["query"]
>;
export type ListVolumesResponse = Json<
  paths["/v1/volumes"]["get"]["responses"][200]
>;
export type GetVolumeResponse = Json<
  paths["/v1/volumes/{volume_id}"]["get"]["responses"][200]
>;
export type UpdateVolumeRequest = Json<
  NonNullable<paths["/v1/volumes/{volume_id}"]["patch"]["requestBody"]>
>;
export type UpdateVolumeResponse = Json<
  paths["/v1/volumes/{volume_id}"]["patch"]["responses"][200]
>;
export type SetWebhookSecretRequest = Json<
  NonNullable<
    paths["/v1/connections/{connection_id}/webhook-secret"]["put"][
      "requestBody"
    ]
  >
>;
export type ListTemplatesQuery = NonNullable<
  paths["/v1/templates"]["get"]["parameters"]["query"]
>;
export type ListTemplatesResponse = Json<
  paths["/v1/templates"]["get"]["responses"][200]
>;
export type GetTemplateResponse = Json<
  paths["/v1/templates/{template_id}"]["get"]["responses"][200]
>;
export type UpdateTemplateRequest = Json<
  NonNullable<paths["/v1/templates/{template_id}"]["patch"]["requestBody"]>
>;
export type UpdateTemplateResponse = Json<
  paths["/v1/templates/{template_id}"]["patch"]["responses"][200]
>;
export type CreateBuildRequest = Json<
  NonNullable<paths["/v1/builds"]["post"]["requestBody"]>
>;
export type CreateBuildResponse = Json<
  paths["/v1/builds"]["post"]["responses"][202]
>;
export type ListBuildsQuery = NonNullable<
  paths["/v1/builds"]["get"]["parameters"]["query"]
>;
export type ListBuildsResponse = Json<
  paths["/v1/builds"]["get"]["responses"][200]
>;
export type GetBuildQuery = NonNullable<
  paths["/v1/builds/{build_id}"]["get"]["parameters"]["query"]
>;
export type GetBuildResponse = Json<
  paths["/v1/builds/{build_id}"]["get"]["responses"][200]
>;
export type ListEnvGroupsResponse = Json<
  paths["/v1/apps/{app_id}/env-groups"]["get"]["responses"][200]
>;
export type GetEnvGroupResponse = Json<
  paths["/v1/apps/{app_id}/env-groups/{name}"]["get"]["responses"][200]
>;
export type UpdateEnvGroupRequest = Json<
  NonNullable<
    paths["/v1/apps/{app_id}/env-groups/{name}"]["patch"]["requestBody"]
  >
>;
export type UpdateEnvGroupResponse = Json<
  paths["/v1/apps/{app_id}/env-groups/{name}"]["patch"]["responses"][200]
>;
export type PutEnvGroupRequest = Json<
  NonNullable<
    paths["/v1/apps/{app_id}/env-groups/{name}"]["put"]["requestBody"]
  >
>;
export type PutEnvGroupResponse = Json<
  paths["/v1/apps/{app_id}/env-groups/{name}"]["put"]["responses"][200]
>;
export type SetEnvGroupValueRequest = Json<
  NonNullable<
    paths["/v1/apps/{app_id}/env-groups/{name}/{key}"]["put"]["requestBody"]
  >
>;
export type ListConnectionsQuery = NonNullable<
  paths["/v1/connections"]["get"]["parameters"]["query"]
>;
export type ListConnectionsResponse = Json<
  paths["/v1/connections"]["get"]["responses"][200]
>;
export type GetConnectionResponse = Json<
  paths["/v1/connections/{connection_id}"]["get"]["responses"][200]
>;
export type ListEnvEventsQuery = NonNullable<
  paths["/v1/env-events"]["get"]["parameters"]["query"]
>;
export type ListEnvEventsResponse = Json<
  paths["/v1/env-events"]["get"]["responses"][200]
>;
export type ListLimitsResponse = Json<
  paths["/v1/flags"]["get"]["responses"][200]
>;
export type GetLimitResponse = Json<
  paths["/v1/flags/{flag}"]["get"]["responses"][200]
>;
export type ListInstanceEventsQuery = NonNullable<
  paths["/v1/instance-events"]["get"]["parameters"]["query"]
>;
export type ListInstanceEventsResponse = Json<
  paths["/v1/instance-events"]["get"]["responses"][200]
>;
export type SearchStoredLogsQuery = NonNullable<
  paths["/v1/logs"]["get"]["parameters"]["query"]
>;
export type SearchStoredLogsResponse = Json<
  paths["/v1/logs"]["get"]["responses"][200]
>;
export type AggregateStoredLogsRequest = Json<
  NonNullable<paths["/v1/logs/aggregations"]["post"]["requestBody"]>
>;
export type AggregateStoredLogsResponse = Json<
  paths["/v1/logs/aggregations"]["post"]["responses"][200]
>;
export type GetMetricsQuery = NonNullable<
  paths["/v1/metrics"]["get"]["parameters"]["query"]
>;
export type GetMetricsResponse = Json<
  paths["/v1/metrics"]["get"]["responses"][200]
>;
export type GetNodeKeyQuery = NonNullable<
  paths["/v1/node-key"]["get"]["parameters"]["query"]
>;
export type GetNodeKeyResponse = Json<
  paths["/v1/node-key"]["get"]["responses"][200]
>;
export type ListSandboxesQuery = NonNullable<
  paths["/v1/sandboxes"]["get"]["parameters"]["query"]
>;
export type ListSandboxesResponse = Json<
  paths["/v1/sandboxes"]["get"]["responses"][200]
>;
export type CreateSandboxRequest = Json<
  NonNullable<paths["/v1/sandboxes"]["post"]["requestBody"]>
>;
export type CreateSandboxResponse = Json<
  paths["/v1/sandboxes"]["post"]["responses"][202]
>;
export type GetSandboxQuery = NonNullable<
  paths["/v1/sandboxes/{sandbox_id}"]["get"]["parameters"]["query"]
>;
export type GetSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}"]["get"]["responses"][200]
>;
export type UpdateSandboxRequest = Json<
  NonNullable<paths["/v1/sandboxes/{sandbox_id}"]["patch"]["requestBody"]>
>;
export type UpdateSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}"]["patch"]["responses"][200]
>;
export type GetSandboxActivityResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/activity"]["get"]["responses"][200]
>;
export type ListEnvResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/env"]["get"]["responses"][200]
>;
export type UpdateEnvRequest = Json<
  NonNullable<paths["/v1/sandboxes/{sandbox_id}/env"]["patch"]["requestBody"]>
>;
export type UpdateEnvResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/env"]["patch"]["responses"][200]
>;
export type SetEnvRequest = Json<
  NonNullable<
    paths["/v1/sandboxes/{sandbox_id}/env/{key}"]["put"]["requestBody"]
  >
>;
export type SetEnvResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/env/{key}"]["put"]["responses"][200]
>;
export type CreateExecTokenRequest = Json<
  NonNullable<
    paths["/v1/sandboxes/{sandbox_id}/exec-token"]["post"]["requestBody"]
  >
>;
export type CreateExecTokenResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/exec-token"]["post"]["responses"][201]
>;
export type ForkSandboxRequest = Json<
  NonNullable<paths["/v1/sandboxes/{sandbox_id}/fork"]["post"]["requestBody"]>
>;
export type ForkSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/fork"]["post"]["responses"][202]
>;
export type PauseSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/pause"]["post"]["responses"][202]
>;
export type CreatePreviewTokenQuery = NonNullable<
  paths["/v1/sandboxes/{sandbox_id}/preview-token"]["post"]["parameters"][
    "query"
  ]
>;
export type CreatePreviewTokenResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/preview-token"]["post"]["responses"][201]
>;
export type RestartSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/restart"]["post"]["responses"][202]
>;
export type ResumeSandboxQuery = NonNullable<
  paths["/v1/sandboxes/{sandbox_id}/resume"]["post"]["parameters"]["query"]
>;
export type ResumeSandboxResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/resume"]["post"]["responses"][202]
>;
export type CreateSshCertRequest = Json<
  NonNullable<
    paths["/v1/sandboxes/{sandbox_id}/ssh-cert"]["post"]["requestBody"]
  >
>;
export type CreateSshCertResponse = Json<
  paths["/v1/sandboxes/{sandbox_id}/ssh-cert"]["post"]["responses"][200]
>;
export type ListSnapshotsQuery = NonNullable<
  paths["/v1/snapshots"]["get"]["parameters"]["query"]
>;
export type ListSnapshotsResponse = Json<
  paths["/v1/snapshots"]["get"]["responses"][200]
>;
export type CreateSnapshotRequest = Json<
  NonNullable<paths["/v1/snapshots"]["post"]["requestBody"]>
>;
export type CreateSnapshotResponse = Json<
  paths["/v1/snapshots"]["post"]["responses"][202]
>;
export type GetSnapshotQuery = NonNullable<
  paths["/v1/snapshots/{snapshot_id}"]["get"]["parameters"]["query"]
>;
export type GetSnapshotResponse = Json<
  paths["/v1/snapshots/{snapshot_id}"]["get"]["responses"][200]
>;
export type UpdateSnapshotRequest = Json<
  NonNullable<paths["/v1/snapshots/{snapshot_id}"]["patch"]["requestBody"]>
>;
export type UpdateSnapshotResponse = Json<
  paths["/v1/snapshots/{snapshot_id}"]["patch"]["responses"][200]
>;
export type CreateSupportRequestRequest = Json<
  NonNullable<paths["/v1/support-requests"]["post"]["requestBody"]>
>;
export type CreateSupportRequestResponse = Json<
  paths["/v1/support-requests"]["post"]["responses"][201]
>;
