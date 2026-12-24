# TypeScript public shape

Types only. Nothing here runs yet. Start with `examples/`.

```
Sandbox.create / connect / list      = beyond.sandboxes      (new Beyond() for other settings)
        |
     Sandbox ── lifecycle, fork, snapshot, env, network, metrics ──> Beyond API (API key)
        |
        ├── exec, shell, files, logs, jobs ──> the sandbox itself (short-lived token, one request each)
        └── engine  (@beyond.dev/execd: same connection, for your own helpers)

beyond.api = every other operation          Snapshot, Template, Build = same pattern as Sandbox
```

`src/` is one file per area. `src/api.ts` imports `paths` from `src/generated/platform.ts`.
`builds.ts` and `templates.ts` wait for the builds API to reach main.

## Choices that break a convention

| Choice | Why |
|---|---|
| Only `create` and `fork` give a handle that works with `await using` | Leaving a scope must never delete a sandbox you only connected to |
| `connect(id)` never wakes or resumes, unlike some SDKs | Resuming starts billing |
| `waitTimeoutMs`, not `timeoutMs`, on lifecycle calls | Elsewhere `timeoutMs` on create means lifetime. Here that fails to compile |
| `timeoutMs` on a command throws, though exit codes don't | The limit is yours, so hitting it is not the program's result |
| `files.read` gives text, `readBytes` bytes (the engine's `read` gives bytes) | Matches `stdout` and `stdoutBytes` |
| `exec` reports `killed`, the API says `background` | The processes are dead by the time you read it |
| One `BeyondError` with a `code`, not a class per error | `isBeyondError(e, code)` narrows to that code's fields. Codes are the API's own |
| Unknown values are `status: "unknown"` plus `apiStatus` | A `string & {}` member would stop unions narrowing |
| `beyond.api` keeps the API's `snake_case`, not camelCase | A blind converter renames your own keys, such as variable and label names |
| `beyond.limits.increase` requires your `idempotencyKey` | It spends money |

## Compiler messages that read badly

A secret without `allowedHosts` says `Property 'secret' is missing`, which invites `secret: false`.
Hosts on a setting says `string[]` is not assignable to a tuple. Both are how TypeScript reports
unions, and reordering did not change them. The runtime check must name the fix, and a
key-shaped setting is still refused.

## Gaps (nothing invented to cover them)

- **Engine release:** file delete and etag, job `name` and `retainBytes`, log counts and fields, `code`/`hint`/`retryable` on its errors, no default 120 s limit, redirect refusal.
- **Engine:** `JobEnd` is `{exitCode | null, signal | null}`, not a union, so a job's end does not narrow. Fix it there.
- **API:** resume does not say whether memory survived. Stored logs don't say the plan lacks export. `env-events` can't filter by sandbox. A refused group delete is a plain `conflict` without names. A missing permission is not named. One-shot exec doesn't flag a timeout (only exit 124). Tags have no concurrency guard.
- **Builds:** `note`, live output and branch listing wait for main. Deleting a template is not settled.

## Questions

| # | Question | Recommendation |
|---|---|---|
| 1 | The API says `inactive` and `created`. Show `sleeping` and `starting`? | Yes |
| 2 | Should `sandbox.logs()` read every scope, unlike the engine? | Yes |
| 3 | `jobs.list()` misses jobs in other scopes (engine `"default"`, REST `""`) | One default in both |
| 4 | Keep `beyond.api` in `snake_case`? | Yes |
| 5 | One error class, or `SandboxPausedError` and friends as the plan shows? | One class |
| 6 | Sandboxes have `connect` only, no `get`? | Yes |
| 7 | Key pinning in CI: `nodeKeyId` / `BEYOND_NODE_KEY_ID`, and claim nothing without it? | Yes |
| 8 | `update` overwrites unless you pass `ifVersion`. Check by default instead? | No: background changes would cause false conflicts |
| 9 | Add `timed_out` to the one-shot exec reply? | Yes, in execd |

## Where everything is

`S` = a `Sandbox`, `j` = a job. Operations are under `/v1`; `{b}` = `/sandboxes/{id}`.

| Operations | Name |
|---|---|
| POST, GET /sandboxes; GET, PATCH, DELETE {b} | `Sandbox.create`, `list`, `connect`/`S.refresh`, `S.update`, `S.delete` |
| POST {b}/pause, resume, restart, fork; GET {b}/activity | `S.pause`, `resume`, `restart`, `fork`, `activity` |
| POST {b}/exec-token, ssh-cert, preview-token; DELETE {b}/exec-tokens | `S.execToken`, `sshCertificate`, `previewUrl`, `revokeExecTokens` |
| GET /flags, /flags/{flag}; POST /flags/{flag}/increase | `beyond.limits.list`, `get`, `increase` |
| POST, GET /snapshots; GET, PATCH, DELETE /snapshots/{id} | `S.snapshot`, `Snapshot.list`, `get`, `addTag`/`removeTag`/`setTags`/`setTemplate`, `delete` |
| GET /node-key | None: fetched by the SDK; `ClientOptions.nodeKeyId` |
| GET, PATCH {b}/env; PUT, DELETE {b}/env/{key} | `S.env.list`, `setAll`, `set`, `delete` |
| GET, PUT, PATCH, DELETE /apps/{app}/env-groups[/{name}[/{key}]] | `beyond.envGroups.list`, `get`, `replace`, `update`, `delete`, `set`, `unset` |
| POST, DELETE /connections/{id}/sandboxes/{sandbox} | `S.connections.link`, `unlink` |
| GET /logs; POST /logs/aggregations (platform) | `S.storedLogs`, `beyond.logs.search`, `count` |
| GET /metrics, /env-events, /instance-events | `S.metrics`, `beyond.envEvents.list`, `S.events` |
| guest POST /exec | `S.exec`, `shell`, `stream` |
| guest POST, GET /jobs; GET, PATCH /jobs/{id} | `S.jobs.start`, `list`, `get`, `resume`; `j.info`, `keep`, `resize`, `markSeen` |
| guest DELETE /jobs, /jobs/{id}; POST stop, signal, stdin; GET output | `S.jobs.wipe`, `j.remove`, `j.kill`, `j.signal`, `j.stdin`, `j.output`/`collect`/`wait` |
| guest GET, PUT, DELETE /files; GET stat, list, search; GET, PUT archive | `S.files.read`/`readBytes`/`readStream`, `write`, `delete`, `stat`, `list`, `search`; `S.download`, `upload` |
| guest GET /logs, /logs/fields; POST /logs/aggregations | `S.logs`, `logFields`, `countLogs` |

| Feature item: name (or why not) |
|---|
| `sbx-paused` code `paused`. `sbx-wait` lifecycle calls, `start_failed`. `sbx-name` `name?`. `sbx-expiry` `expiresAt`, `ttlSeconds`. `sbx-late` `action_refused`, `action_timed_out`, `wait_timeout`, `state.needsRestart`, `change_not_applied` |
| `sbx-memory-lost` API gap. `sbx-sleep` status `sleeping`. `sbx-durable` TSDoc on `Files`. `sbx-size` `memoryMb`, `vcpus`. `sbx-repo` `repo`, `repo_connection_ambiguous`. `sbx-money` `limits.increase`, `plan_limit`. `sbx-awake` TSDoc on jobs. `sbx-conflict` `ifVersion`, `version_conflict`. `sbx-tenant` `tenantId` |
| `fork-memory`, `fork-files` `ForkOptions.mode`. `fork-fail` `fork_failed`. `fork-restored` `state.source.restored`. `snap-tags` `addTag`. `snap-ready` `startup`. `snap-paused` `paused`. `snap-volumes` `has_volumes`, `mode` |
| `tpl-start` `create({template})`. `tpl-save` `snapshot({template})`. `tpl-default`, `tpl-names` TSDoc on `Template`, `tags`. `tpl-wait` `build.wait`. `tpl-retry` `build.retry`, `idempotencyKey`. `tpl-hidden` `BuildOutput`. `tpl-errors` `build_failed`, `snapshot_in_use`, `snapshot_tagged`, `snapshot_not_ready`, `build_in_progress`, `idempotency_conflict` |
| `tpl-branches` `beyond.repos.branches`. `tpl-build` `BuildOptions`. `tpl-output` `onOutput`, `build.follow`. `tpl-fail` `build_failed`. `tpl-manage` `Template.list`, `Build.list`/`get`/`delete` (template delete: not settled). `tpl-api` waits for main |
| `cmd-shell` `exec`, `shell`. `cmd-check` `check`. `cmd-one-request`, `cmd-once` TSDoc on `ExecResult`, `outcome_unknown`. `cmd-timeout` `timeoutMs`, `command_timeout`. `cmd-background` `killed`. `cmd-large` `output_too_large`. `cmd-terminal` `jobs.start({pty})`, `resize` |
| `job-all` `jobs.scope`. `job-hold` `hold`, `keep`. `job-limits` TSDoc on jobs. `job-reconnect`, `job-same` `j.output`, `jobs.resume`. `job-gap` `chunk.dropped`. `job-text` `encoding: "utf8"`. `job-input` `j.stdin`. `job-ended` `shell_exit`, `JobInfo.state`. `job-callback` `keep({notify})` |
| `file-exact` `readBytes`, `write`. `file-write` `write`, `ifUnchanged`. `file-partial` `upload`, `download` errors. `file-cut` `Truncation`. `file-folders` `upload`, `download` |
| `secret-use`, `env-one`, `env-hosts`, `env-url`, `env-refs` `EnvVar`. `env-mistakes` `invalid_env_var`, `type-tests/`. `env-rotate`, `env-setting-change` `EnvChange`. `env-race` `generation_conflict`, `bigint`. `env-expose` `would_expose`, `EnvWarning`. `env-inherit` TSDoc on `ForkOptions`, `Snapshot`. `env-reach` TSDoc on `SecretVar`. `env-group-use` `conflict` (API gap). `env-codes` `ErrorDetails` |
| `conn-status` `Connection.status`. `net-block` `Outbound`. `net-names` `outbound_entry_invalid`. `net-access` `publicTraffic`, `url`, `previewUrl`, `trafficAccessToken` |
| `log-exec` TSDoc on `S.logs`. `log-query` `query`, `invalid_query`. `log-stored` TSDoc on `StoredLogFilter` (API gap). `log-cursor` `Logs.cursor`. `log-paused` `paused` |
