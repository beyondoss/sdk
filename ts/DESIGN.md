# TypeScript public shape

Start with `examples/`. `ARCHITECTURE.md` says which parts run.

```
Sandbox.create / connect / list      = beyond.sandboxes      (new Beyond() for other settings)
        |
     Sandbox ── lifecycle, fork, snapshot, env, network, metrics ──> Beyond API (API key)
        |
        ├── exec, shell, files, logs, jobs ──> the sandbox itself (short-lived token)
        └── engine  (@beyond.dev/execd: same connection, for your own helpers)

beyond.api = every other operation          Snapshot, Volume, Template, Build = same pattern as Sandbox
```

`src/` is one file per area. `src/api.ts` imports `paths` from `src/generated/platform.ts`.

## Choices that break a convention

| Choice                                                                       | Why                                                                                                   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Only `create` and `fork` give a handle that works with `await using`         | Leaving a scope must never delete a sandbox you only connected to                                     |
| `connect(id)` never wakes or resumes, unlike some SDKs                       | Resuming starts billing                                                                               |
| `waitTimeoutMs`, not `timeoutMs`, on lifecycle calls                         | Elsewhere `timeoutMs` on create means lifetime. Here that fails to compile                            |
| `timeoutMs` on a command throws, though exit codes don't                     | The limit is yours, so hitting it is not the program's result                                         |
| `files.read` gives text, `readBytes` bytes (the engine's `read` gives bytes) | Matches `stdout` and `stdoutBytes`                                                                    |
| `files.list` shows everything, `files.search` skips ignored files            | A folder listing with files missing is wrong; a search of `node_modules` is noise. Both take `ignore` |
| Listed and found paths include the folder asked for                          | They go straight back into `read`                                                                     |
| `files.stat` has an `etag` only with `etag: true`                            | It hashes the whole file                                                                              |
| Env groups take `appId` as an option                                         | As `create`: the default project when none is named                                                   |
| `command_failed` has `result` or `jobId`, one code for both                  | A command and a job fail the same way; `exitCode`, `signal` and `outputTail` are on both              |
| `exec` reports `killed`, the API says `background`                           | The processes are dead by the time you read it                                                        |
| One `BeyondError` with a `code`, not a class per error                       | `isBeyondError(e, code)` narrows to that code's fields. Codes are the API's and the sandbox's own     |
| Unknown values are `status: "unknown"` plus `apiStatus`                      | A `string & {}` member would stop unions narrowing                                                    |
| `beyond.api` keeps the API's `snake_case`, not camelCase                     | A blind converter renames your own keys, such as variable and label names                             |
| A refusal's `limit` is an open string union                                  | A new name must pass on                                                                               |
| Agent tools answer a failure and never throw it, in `snake_case`             | A model reads them, and they are the MCP server's names                                               |
| `agentTools` with `folder` has no `exec`                                     | A limit a command walks around is not a limit                                                         |

## One way to handle errors

Every failure the SDK throws is a `BeyondError` with `code`, `hint` and `retryable`, whether
it came from the API, a job, a terminal, logs or files.

- Each engine error has `code`, `hint` and `retryable`.
- The SDK wraps what `jobs`, `stream` and `logs()` return, including their async iterators, and
  turns each engine error into a `BeyondError` with its code and `retryable`, our hint, the code's
  fields, the HTTP status, and the engine error as `cause`. The engine's classes are not exported.
- One code per meaning: the engine's `invalid_request` is `bad_input`, its `auth` is
  `unauthorized`, its connect and transport errors are `transport` (`retryable` tells them apart).
- When the answer to a create, fork, snapshot or restart never came, the error carries
  `idempotencyKey` (create also `sandboxName`): the same call with that key gets what was made.
  `retryable` is false when the SDK chose the key, since the same call would choose another.
- When one fails after it answered, the error carries `sandboxIds` and `snapshotId`: what was
  made still exists.
- An option the SDK does not know is `bad_input`, also from JavaScript, before anything is sent.
- `sandbox.engine` is the exception, on purpose: it is the raw engine and throws the engine's errors.
- Aborting your own `signal` throws the signal's reason. In `create` and `fork` it also deletes
  what the call made, first; a timeout (`waitTimeoutMs`) keeps it and names it.

Inside a sandbox, the engine owns retry and reconnect and the wrapper only
translates. Requests to the API are retried here: see ARCHITECTURE.md.

## Compiler messages that read badly

A secret without `allowedHosts` says `Property 'secret' is missing`, which invites `secret: false`.
Hosts on a setting says `string[]` is not assignable to a tuple. Both are how TypeScript reports
unions, and reordering did not change them. The runtime check must name the fix, and a
key-shaped setting is still refused.

## Gaps (nothing invented to cover them)

- **Engine, files:** its file calls take no `signal`.
- **API:** resume does not say whether memory survived. An activity record can be empty, so its times are `null`. Stored logs don't say the plan lacks export. A refused group delete is a plain `conflict` without names. A missing permission is not named.
- **Builds:** branch listing has no route. A build's absent `output` does not say whether there is none or you may not see it. A build has no cursor or end offset for its stored output, so a cut copy is joined to live output by matching text.

## Decided

`starting` for the API's `created`. `inactive` stays the API's word: idle sleep is
reported as `active`, so `sleeping` would promise what never shows. `logs()` reads every scope.
One default job scope. `beyond.api` in `snake_case`. One `BeyondError`. `connect`, no `get`.
Key pinning takes the whole public key (`nodeKey`, `BEYOND_NODE_KEY`), and the remembered value
is the whole key and the workspace, per API address and `tenantId`; with neither, nothing is claimed. A variable refused by the API keeps its
code on create, fork and group writes, where the API puts it at the start of the message. No change to a sandbox checks a version unless asked (`ifVersion`).

## Where everything is

`S` = a `Sandbox`, `j` = a job. Operations are under `/v1`; `{b}` = `/sandboxes/{id}`.

| Operations                                                              | Name                                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| POST, GET /sandboxes; GET, PATCH, DELETE {b}                            | `Sandbox.create`, `list`, `connect`/`S.refresh`, `S.update`, `S.delete`                                      |
| POST {b}/pause, resume, restart, fork; GET {b}/activity                 | `S.pause`, `resume`, `restart`, `fork`, `activity`                                                           |
| POST {b}/exec-token, ssh-cert, preview-token; DELETE {b}/exec-tokens    | `S.execToken`, `sshCertificate`, `previewUrl`, `revokeExecTokens`                                            |
| GET /flags, /flags/{flag}; POST /support-requests                       | `beyond.limits.list`, `get`; `beyond.supportRequests.create`                                                 |
| POST, GET /snapshots; GET, PATCH, DELETE /snapshots/{id}                | `S.snapshot`, `Snapshot.list`, `get`, `addTag`/`removeTag`/`setTags`/`setTemplate`, `delete`                 |
| POST, GET /volumes; GET, PATCH, DELETE /volumes/{id}                    | `Volume.create`, `list`, `get`, `update`, `delete`                                                           |
| GET /templates; GET, DELETE /templates/{id}                             | `Template.list`, `get`, `delete`; `Template.build` is `Build.start` + `wait`                                 |
| POST, GET /builds; GET, DELETE /builds/{id}                             | `Build.start`, `list`, `get`; `b.wait`, `follow`, `retry`, `delete`                                          |
| GET /node-key                                                           | None: fetched by the SDK; `ClientOptions.nodeKey`                                                            |
| GET, PATCH {b}/env; PUT, DELETE {b}/env/{key}                           | `S.env.list`, `setAll`, `set`, `delete`                                                                      |
| GET, PUT, PATCH, DELETE /apps/{app}/env-groups[/{name}[/{key}]]         | `beyond.envGroups.list`, `get`, `replace`, `setAll`, `delete`, `set`, `unset`                                |
| POST, DELETE /connections/{id}/sandboxes/{sandbox}                      | `S.connections.link`, `unlink`                                                                               |
| GET /logs; POST /logs/aggregations (platform)                           | `S.storedLogs`, `beyond.logs.search`, `count`                                                                |
| GET /metrics, /env-events, /instance-events                             | `S.metrics`, `beyond.envEvents.list`, `S.events`                                                             |
| guest POST /exec                                                        | `S.exec`, `shell`, `stream`                                                                                  |
| guest POST, GET /jobs; GET, PATCH /jobs/{id}                            | `S.jobs.start`, `list`, `get`, `resume`; `j.info`, `keep`, `markSeen`; `resize` when `j.terminal`            |
| guest DELETE /jobs, /jobs/{id}; POST stop, signal, stdin; GET output    | `S.jobs.wipe`, `j.remove`, `j.kill`, `j.signal`, `j.stdin`, `j.output`/`collect`/`wait`                      |
| guest GET, PUT, DELETE /files; GET stat, list, search; GET, PUT archive | `S.files.read`/`readBytes`/`readStream`, `write`, `delete`, `stat`, `list`, `search`; `S.download`, `upload` |
| guest GET /logs, /logs/fields; POST /logs/aggregations                  | `S.logs`, `logFields`, `countLogs`                                                                           |

| Feature item: name (or why not)                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sbx-paused` code `paused`. `sbx-wait` lifecycle calls, `start_failed`. `sbx-name` `name?`. `sbx-expiry` `expiresAt`, `ttlSeconds`. `sbx-late` `action_refused`, `action_timed_out`, `wait_timeout`, `state.needsRestart`, `change_not_applied`                                                                                                                                                                    |
| `sbx-memory-lost` API gap. `sbx-sleep` status `inactive`. `sbx-durable` TSDoc on `Files`. `sbx-size` `memoryMb`, `vcpus`. `sbx-repo` `repo`, `repo_connection_ambiguous`. `sbx-money` `plan_limit`, `supportRequests.create`. `sbx-awake` TSDoc on jobs. `sbx-conflict` `ifVersion`, `version_conflict`. `sbx-tenant` `tenantId`                                                                                   |
| `fork-memory`, `fork-files` `ForkOptions.mode`. `fork-fail` `fork_failed`. `fork-restored` `state.source.restored`. `snap-tags` `addTag`. `snap-ready` `startup`. `snap-paused` `paused`. `snap-volumes` always included                                                                                                                                                                                           |
| `tpl-start` `create({template})`. `tpl-save` `snapshot({template})`. `tpl-default`, `tpl-names` TSDoc on `Template`, `tags`. `tpl-wait` `build.wait`. `tpl-retry` `build.retry`, `idempotencyKey`. `tpl-hidden` `BuildOutput`. `tpl-errors` `build_failed`, `snapshot_in_use`, `snapshot_tagged`, `snapshot_not_ready`, `build_in_progress`, `idempotency_conflict`                                                |
| `tpl-branches` no method (no route). `tpl-build` `BuildOptions`. `tpl-output` `onOutput`, `build.follow`. `tpl-fail` `build_failed`. `tpl-manage` `Template.list`/`get`/`delete`, `Build.list`/`get`/`delete`. `tpl-api` done                                                                                                                                                                                      |
| `cmd-shell` `exec`, `shell`. `cmd-check` `check`. `cmd-one-request`, `cmd-once` TSDoc on `ExecResult`, `outcome_unknown`. `cmd-timeout` `timeoutMs`, `command_timeout`. `cmd-background` `killed`. `cmd-large` `output_too_large`. `cmd-terminal` `jobs.start({pty})`, `resize`                                                                                                                                    |
| `job-all` `jobs.scope`. `job-hold` `hold`, `keep`. `job-limits` TSDoc on jobs. `job-reconnect`, `job-same` `j.output`, `jobs.resume`; waiting for "up": `j.waitForOutput`. `job-gap` `chunk.dropped`. `job-text` `encoding: "utf8"`. `job-input` `j.stdin`. `job-ended` `shell_exit`, `JobInfo.state`. `job-callback` `keep({notify})`                                                                             |
| `file-exact` `readBytes`, `write`. `file-write` `write`, `ifUnchanged`. `file-partial` `upload`, `download` errors. `file-cut` `Truncation`. `file-folders` `upload`, `download`                                                                                                                                                                                                                                   |
| `secret-use`, `env-one`, `env-hosts`, `env-url`, `env-refs` `EnvVar`. `env-mistakes` `invalid_env_var`, `type-tests/`. `env-rotate`, `env-setting-change` `EnvChange`. `env-race` `generation_conflict`, `bigint`. `env-expose` `would_expose`, `EnvWarning`. `env-inherit` TSDoc on `ForkOptions`, `Snapshot`. `env-reach` TSDoc on `SecretVar`. `env-group-use` `conflict` (API gap). `env-codes` `ErrorDetails` |
| `conn-status` `Connection.status`. `net-block` `Outbound`. `net-names` `outbound_entry_invalid`. `net-access` `publicTraffic`, `url`, `previewUrl`, `trafficAccessToken`                                                                                                                                                                                                                                           |
| `log-exec` TSDoc on `S.logs`. `log-query` `query`, `invalid_query`. `log-stored` TSDoc on `StoredLogFilter` (API gap). `log-cursor` `Logs.cursor`. `log-paused` `paused`                                                                                                                                                                                                                                           |
