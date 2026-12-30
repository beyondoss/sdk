# Architecture

One public package per language. TypeScript is in `ts/` (`@beyond.dev/sdk`).
Python is in `py/` (`beyond-sdk`). There are no npm workspaces.

```
specs/platform.json ─┐                      ┌─> ts/src/generated/ ─> ts/src/ ─> ts/dist/
specs/guest.json ────┼─> ts/tools/generate ─┘
specs/coverage.json ─┴─> scripts/coverage.mts (fails when a spec has something new)
```

## Specs and generated types

- `specs/platform.json` is the document served at `/openapi.json` by the Beyond
  API. `specs/guest.json` is the one it serves at `/sandbox/openapi.json`: the
  operations inside a sandbox, as Beyond offers them. It is not execd's own
  document, which differs in its security, title and servers, and has health
  routes. Both are byte copies.
- `generate:types` writes `platform.ts`, `guest.ts`, `names.ts` and
  `guest-errors.ts`. The same
  input gives the same bytes, and `check:ts` fails on any difference.
- The platform document numbers component names that collide
  (`CreateRequestBody3`), and the numbers move. Those schemas, and the request
  and response wrappers, are written out where they are used.
- Public names come from the `name` of an operation in `specs/coverage.json`, and
  point at the operation, not at a schema. Code outside `generated/` uses
  `names.ts` or `paths["/v1/..."]`, never a numbered schema.

`sync:specs` (`scripts/sync-specs.mts`) takes both documents from the API or a
folder, regenerates, and reports what coverage and the types now say.
`sync-api.yml` runs it daily and opens a pull request: one job reads the fetched
documents and can write nothing, another writes and runs none of them.

The platform contract covers sandbox and environment group history. Hosted
agent sessions and automations have been retired, including their generated
operations. Node key reads use the workspace key without a session selector.
The Python generator hides notification destinations, signing secrets and
private billing links when printing generated values.

## Coverage

`specs/coverage.json` says, for every operation in both documents, one of:
reached through `beyond.api`, left out (with a reason), or given a handwritten
method. For the last kind it also lists every input, output field, enum choice
and error field, with shared shapes written once. `scripts/coverage.mts` derives
the same lists from the documents and fails on any difference.

It records what has been decided, not what is built: a listed operation may not
have its method or its end-to-end test yet.

## Public shape

`ts/src/` is the public API, one file per area; `ts/DESIGN.md` says how it fits
together. What runs it is in `ts/src/core/`. `ts/examples/` is compiled with the package, and the end-to-end tests run every file in it.
`ts/type-tests/mistakes.ts` holds code that must not compile:
`scripts/type-mistakes.mts` fails unless each block is refused for the reason it
names.

## How the TypeScript client works

```
Beyond ── sandboxes, snapshots, volumes, api ─┐
SandboxHandle ── lifecycle, fork, history ────┼─> api-client ─> Http ─> Beyond API
                                              │   (spec types)   (one door)
ExecAccess ── command token of one sandbox ───┘

exec, shell, stream, files,  ─> @beyond.dev/execd ─> Guest ─> the sandbox
upload, download, engine        (the protocol)       (one door)
```

Built: the client, errors, retries, paging, `beyond.api`, sandbox create,
connect, list, lifecycle, update, URLs, tokens and SSH certificates, fork,
snapshots, volumes, builds and templates, limits, support requests, metrics and events,
variables and secrets, connections, commands, jobs, terminals and logs, files, upload and
download.

**One door** (`core/http.ts`). Every API request passes it. The key goes to the
`baseUrl` host only, over HTTPS (plain HTTP for this machine only), and a
redirect is an error. Each request has a time limit, 60 s by default, plus
25 s for one that asks the API to hold it (`wait=`). The host is `baseUrl`, then
`BEYOND_BASE_URL`. Every error from an answer carries its `X-Request-Id`.

**Answers are checked** (`core/answer.ts`, `core/wire.ts`). Each field the SDK
reads is `unknown` until checked; a missing or wrong one is `protocol`, naming
it. The checks are written against the generated types, so a spec change fails
the build. New fields and new enum words are accepted. `beyond.api` is not
checked: it is typed by the spec alone.

**Unknown options** (`core/options.ts`). Every method that takes options refuses
a key it does not know before sending anything. Each list of keys is a record of
the option type, so it fails to compile when the two differ.

**Network rules.** `outbound.allow` takes addresses and CIDRs. Anything else is
`outbound_entry_invalid` before a request is sent, with a pointer to a secret's
`allowedHosts`; the API judges the rest. `beyond.api` sends what it is given.

**Connections** (`core/connections.ts`). One list, `GET /v1/connections`, serves
the account and, by `sandbox_id`, one sandbox. An empty `sandboxId` is refused,
since the API would read it as no filter. A sandbox that is unknown or deleted
lists nothing, while `link` and `unlink` on it are `not_found`. A second
connection for a host the sandbox already has is `host_conflict`.

Sandbox creation accepts `connectionIds` (`connection_ids` in Python) or
`connections` for workspace names. A caller cannot mix them. Both clients copy
the supplied list before the first await. Only the server resolves names,
pinning the IDs at admission. A keyed retry sends the same selector without
reading the connection list. A name may be deliberately reassigned after
deletion. Only a new request can pick up its new ID. The optional `name`
on an account in the connection list is separate from its display label.
Choose up to one AWS role and one Google Cloud connection. Private checkout
uses `repo` as before. Omitting both fields or supplying an empty ID list adds no request. A required
create waits for startup and installation together on the original deadline.
It reads `GET /v1/sandboxes/{id}?wait=ready` even on a keyed replay. The
server remembers which connections the create required. A later link cannot
satisfy a withdrawn grant. Only a running sandbox with a `ready` result
succeeds. A pending result keeps the wait open. A lost reply repeats the
same read. A plain GET cannot report the accepted set. Unknown history
fails closed. A refusal or withdrawal identifies the affected connection
when known. On refusal, failed installation or expiry the SDK attempts
bounded cleanup only for its own fresh key and only if the server identified
the failed connection. A timeout, unreadable inventory or stopped sandbox
leaves the sandbox ID available for inspection. A confirmed connection
failure keeps both IDs even if cleanup runs past the deadline. Caller keys
may replay earlier work. A later `link` still returns before installation.

**Retries** (2 by default, honoring `Retry-After` up to 60 s):

| Request                                                                     | Sent again                                |
| --------------------------------------------------------------------------- | ----------------------------------------- |
| GET, PUT, DELETE                                                            | when the reply was lost or was 429 or 5xx |
| POST create, fork, restart, snapshot, build (with an `Idempotency-Key`)     | the same, with the same bytes             |
| POST exec-token, preview-token, ssh-cert                                    | the same                                  |
| POST support request (the same one twice in a day is sent once)             | the same                                  |
| POST link a connection to a sandbox (linking twice links once)              | the same                                  |
| POST volume (its name gives back the volume that has it)                    | the same                                  |
| any other POST, and PATCH                                                   | no                                        |
| anything the API refused before acting (rate, overloaded, node_unavailable) | yes                                       |

A `PATCH` answered `node_unavailable` is the exception: a new size was already
saved, so it is not resent and the error is `change_not_applied`.

A generated sandbox name is derived from the idempotency key, so running a
program again with its own key sends the same request. Not with `envVars`: each
client seals them afresh, and the API hashes the sealed bytes
(`idempotency_conflict`). Within one client the sealed bytes are kept.

**Limits.** A `plan_limit` carries what `cause` says and nothing else. Its
`limit` is an open string, so that a name newer than the SDK can still be read and
passed to `supportRequests.create`, which sends it as it is. No limit, default or
price is written here.

**Waiting.** Create, connect, snapshot and fork use the API's `wait=`; pause,
resume, restart and update poll, from 200 ms up to 2 s. A pause or resume that
is already pending is this call's too; a pending restart is not, since it lacks
what changed after it began, so `restart` waits it out and sends its own, under
the same limit. Every wait has a limit,
10 minutes unless `waitTimeoutMs` says otherwise (`Infinity`: none), and then
throws `wait_timeout` with the sandbox and snapshot IDs known by then.
While a pause, resume or restart is pending,
a `last_failure` for it is the API's note that the node is being asked again, not
an outcome, so it is read once the action has ended or timed out.
`fork_failed` is never turned into it. A fork with a child that
failed deletes every child, whether or not the reason can be read, and names in
`sandboxIds` only those it could not. When a child cannot be read at all, such as
in an outage, nothing says that it failed: the children are kept, and the error
names them and how to reach them. A time
limit that is not above 0 is `bad_input` before anything is sent. A refusal is `action_refused` and a missed confirmation is
`action_timed_out`. A sandbox can be `active` a moment before its command
address answers: until then it replies 503 and runs nothing.

**Volumes** (`core/volume-handle.ts`, `core/volume-mounts.ts`). A volume is a
disk that outlives its sandboxes, mounted by `create`'s `volumes` and by nothing
else. Before sending, `create` refuses only what the API's document states: not
exactly one of `name` and `volumeId`, a `path` that is not absolute, is `/` or
is under /proc, /sys, /dev or /run, and two paths that are equal or nested. `shared` is not offered: the API takes only `false`. `POST /v1/volumes`
is resent, because the same name gives back the same volume. The rename, a
`PATCH`, is not. `state.volumes` is `undefined` on a handle from `list`,
whose answer leaves them out, and never an empty list in their place.

**Delete just after delete** (`core/held.ts`). A sandbox's delete finishes
after the call returns, and until then its volumes, its snapshot and that
snapshot's template are in use. `delete` of one of them that is refused as in use
looks for a holder that is not on its way out (not `draining`, `stopping`,
`deleting` or `deleted`): by `sandboxId` for a volume, by
`GET /v1/sandboxes?snapshot_id=` for a snapshot, and for a template by its
builds' snapshots against each sandbox's `source`. With one, the refusal is
thrown at once. With none it repeats the delete for at most 60 seconds, then
throws the same error with a hint that says so. It looks again only when the
refusal names another sandbox, or counts more of them. A delete that works makes
one request.

**Builds** (`core/builds.ts`). `Template.build` is `builds.start` then `wait`,
under one time limit. `wait` repeats `GET /v1/builds/{id}?wait=ready`. Without
`appId` a build goes in the app named `default`. Aborting or timing out leaves
the build running: only `delete` stops it.

| A lost reply to      | The key                          | The same key again   |
| -------------------- | -------------------------------- | -------------------- |
| `POST /v1/builds`    | keeps its build, failed ones too | returns that build   |
| `POST /v1/snapshots` | is given back if it failed       | makes a new snapshot |

`retry` sends the failed build's inputs and commit under a new key.

`follow` reads job `setup` of the sandbox whose ID is the build's. While the
build is `building` it waits for that job to appear; the engine reconnects a
dropped stream by offset. If the builder goes first, it goes on from the stored
output (`core/build-output.ts`): uncut, by counting lines; cut to its end, by
matching text. A `[beyond:` line marks a join it cannot prove. With
matching text, output that repeats itself exactly can join at the wrong copy.
A build with no setup commands has no output. `onOutput` failing to follow is a
`BeyondOutputWarning`, not a failed build.

**Tags.** `addTag` and `removeTag` read, then `PATCH` with `If-Match` set to the
tags read (the API's version of them). On `version_conflict` they start again,
for five tries in all.

**Cancelling** (`core/cancel.ts`). When the caller's `signal` aborts `create` or
`fork`, what the call made is deleted before the reason is thrown. A
`waitTimeoutMs` that runs out keeps it.

| The abort lands                | What happens                                     |
| ------------------------------ | ------------------------------------------------ |
| before the request is sent     | nothing is sent                                  |
| while the request is in flight | it is not cut off: its answer is read, then used |
| and the answer is lost         | asked again with the same key and bytes          |
| after the answer               | the sandbox, or every child, is deleted          |

- Asking again can make the sandbox for the first time. It is then deleted. So is
  one made by a retry of a request the API had refused.
- Only what this call made is deleted. The caller's own key can answer with a
  sandbox an earlier call made. The API does not say which it was, and its clock
  (`Date`) is read to the second: one made before this call's second is kept;
  one of that second or later is deleted only if the answer showed it never
  started (`created`), so that it can hold no work, and is otherwise kept and
  named in a `BeyondCleanupWarning`.
- The promise rejects when the deletes are accepted, or 10 s after the abort,
  when every request of the cleanup is cut off. Nothing runs after it.
- The reason is the caller's object and is left alone. A delete that failed, or
  an answer that never came, is a `BeyondCleanupWarning` process warning with
  `sandboxIds`, or `idempotencyKey` and `sandboxName`.
- A fork's own snapshot is the platform's: it deletes it once the last child is
  gone.

**Jobs** (`core/jobs.ts`) are the engine's, one scope at a time (`"default"`).
The engine follows output, reconnects, matches `waitForOutput` and places stdin.
The SDK adds `BeyondError` on every call and iterator, stdin of any size sent as
128 KiB writes in order, and `outcome_unknown` when a start, stop, signal or input
may have happened; a stop or signal is never sent again. A handle says `terminal`, so that a job
from `get` or `resume` narrows to one that can be resized.

`collect` as text is read through the engine's text reader, one decoder per
stream, so a character split in two stays whole. `check` on `wait` or `collect`
throws `command_failed` with the last 4 KiB of output. `wait` has no output, so
a failure reads it then, through a second handle that moves nothing of the
caller's, and removes the job only afterwards. Output that cannot be read leaves
`outputTail` unset.

**Logs.** `sandbox.logs()` and `logFields` and `countLogs` ask the sandbox
(`core/logs.ts`), for every scope unless `allScopes: false`. A read that ends
without a line sets `hint`: logs hold job output only. The engine reconnects
a follow from its last cursor, and the cursor passes through untouched. An entry
of a type the engine does not know comes through as `unknown`, in its place.
`storedLogs` and `beyond.logs` ask the API (`core/stored-logs.ts`), which keeps
job output only for plans with log export and does not say which plan it is. Its
pages run newest first but each is oldest first inside, so the SDK turns each
around when the order is newest. A page also carries `retention` and `clamped`.

**Command tokens** (`core/access.ts`). Create asks for a 10 minute token while
it waits: one attempt, given up after 5 s or when the sandbox is deleted, so that
it does not hold a finished program open. A token in use is renewed 2 minutes
before it ends, one request at a time, by a timer that never keeps the program
alive; commands go on with the old token meanwhile. Expiry is counted on the
API's clock (`Date`). If this machine's clock was set back since the last answer,
the API refuses the expiry, and the token is asked for once more by the clock in
that refusal.

**Address check.** A token is sent only to `https://{id}-{port}.{edge domain}/`
where the whole address is the one the sandbox itself reports as `exec_url`, the
port is not one of `httpPorts`, and the domain is the preview URL's. The edge
domain is what the API says it is: the SDK has no other source for it. Anything
else is `protocol`, and nothing is sent.

**The sandbox's door** (`core/guest.ts`). One per sandbox handle. The engine is
given a placeholder address; the door puts in the real one, the token and, for a
private sandbox, the traffic token. The API key is never among them, and a
redirect is not followed. It sends a request again only when the answer proves
nothing ran:

| Answer                           | What happens                                         |
| -------------------------------- | ---------------------------------------------------- |
| 401                              | one new token, one more try                          |
| 403, and the traffic token moved | one more try with the new one                        |
| 503                              | again for up to 30 s, from 100 ms up to 250 ms apart |
| 503 or 409 from a paused sandbox | `paused`; nothing resumes it                         |
| no token for a deleted sandbox   | `not_found`, also for a call that was running        |
| any other, or no answer          | handed to the engine, never sent again by the door   |

A streamed body (`upload`, `files.write` of a stream) can be sent only once, so the door first asks the
sandbox for `stat /`, which goes through the table above, and sends the body
when that answers. A refusal the door makes up is marked in its code, so that
the engine does not read a deleted sandbox's `not_found` as a missing file.

The edge asks for 5 s after its own 503, but a new or resumed sandbox's route is
there within a second or so, and the first command is waiting for it.

**Commands** (`core/exec.ts`). `exec` is one request. `killed` is the engine's
`background`, empty when an older sandbox reports none; when it isn't, the
result has a `hint` to use a job.

**Files** (`core/files.ts`) are the engine's calls, with options checked, our
names and `BeyondError`. There is no transport, retry or archive code of the
SDK's own. The engine's file calls take no signal, so the door adds the
caller's to each request. `stat` asks for an `etag`, which hashes the file, only
when told to: 1 GB takes a median 572 ms with it and 15 ms without. The paths
that `list` and `search` answer are joined to the path asked for, so `read` takes
them as they are. A search of one file answers that path itself; a folder can
hold an entry of its own name, so a match equal to the path asked costs one
`stat`. The sandbox doesn't say what it left out, so `skippedIgnored` is the
ignore rule the call asked for. `readStream` reads the first chunk before it resolves, so a missing file
is thrown by the call.

`write` of a stream is passed through chunk for chunk, never held. The stream's
own error is thrown as it is. The call closes the stream however it ends, once
its options are accepted. The engine says when the body never left whole; the
error then says nothing was written. That relies on the sandbox never being
handed a cut body as a whole one, which an end-to-end test holds.

**May it have run?** (`mayHaveRun` in `core/engine-errors.ts`). One answer for
`exec`, `jobs.start`, a job's `kill`, `signal` and stdin writes, and
`files.write` and `delete`. No only when something proves it: the door refused
it, no connection was made, the request is not valid or not offered, a 4xx or a
503, `spawn_failed` (no process started), `disk_full` (nothing fit), or a
streamed body that never left whole. Everything else, a 500, 502, 504, a cut
connection or an unreadable answer, is `outcome_unknown`, with `jobId` for a
job. Its hint says what to look at. It is `retryable` only where sending it
again ends the same way: a `delete`, and a write of text or bytes with no guard.
`upload` is all or nothing, and keeps the engine's code.

**Copies.** `download` asks `stat` first. A file is `readStream` into a new
file beside its place, renamed over it when whole, so a cut copy leaves nothing
but the empty folders made for it,
a link standing there is replaced and the sandbox names nothing on this machine.
A folder is the engine's archive copy, which refuses members that would land
outside the folder, FIFOs and devices, and leaves out and reports links that lead
out of it. It is extracted into a staging folder (`core/staged-folder.ts`),
beside a target not there yet and inside one that is, so a copy that fails or is
aborted changes nothing. A new target is one rename. An existing one is merged:
every entry is checked first, then moved, each whole.

**Whole reads.** `read` and `readBytes` count bytes as they arrive and cancel the
request past `maxBytes`: by default the SDK's own `MOST_HELD_BYTES`, the same
bound an API answer is held to, or a part's `length`. `readStream` holds nothing. `upload` of a string that is a file sends a list of
one.

**Errors** (`core/engine-errors.ts`). The one place an engine error becomes a
`BeyondError`, iterators included. Every code the sandbox's spec lists
(`generated/guest-errors.ts`), and the gateway's, has a name of ours or the types
do not check. A 502 or 504 in the sandbox's place is `unavailable`, not
retryable: the request may have run.

Every code has a hint (`core/hints.ts`); the type refuses a missing or empty
one. The engine's hints are not used. Where one code covers different things, the
place that knows says which: a `not_found` by the resource in the API's path
(`http.ts`) or as a path inside the sandbox, a template that is not there, a port
that is not published, a shell line given as a program.

**Words of the API** (states, sources, build errors, levels and the rest) are
records typed from the generated types (`Words` in `core/json.ts`), so a word the
spec adds does not compile until it is named.

**Aborting `jobs.start`** (`core/jobs.ts`). The job's ID and idempotency key are
chosen before the request. The door says whether it left. If not, nothing is
sent. If so, it is heard out, the job is stopped by its ID, and the abort is
thrown; anything short of that is `outcome_unknown` with `jobId`.

**While waiting.** A read that gets no answer (a lost connection, 429 or 5xx)
says nothing about the sandbox, so `outlast` (`core/wait.ts`) reads on, and gives
up only when none was answered for a minute. Every wait for something the API
has accepted reads this way (create, fork, snapshot, build, pause, resume,
restart, update), and its error says that the work carries on.

**When the answer is lost.** A create, fork, snapshot or restart that fails
without saying nothing was done carries `idempotencyKey` (create also
`sandboxName`); calling again on the same client with it repeats the request. If
the failure comes after the answer, the error carries `sandboxIds` and
`snapshotId` and says how to reach them, as `wait_timeout` does.

**Agent tools** (`tools.ts`, `core/agent-tools.ts`), at
`@beyond.dev/sdk/tools`, an entry point of its own. `exec`, `read_file`,
`write_file`, `edit_file`, `list_dir` and `search` have the names, inputs and
answers of the sandbox's MCP server (ai repo, `sandbox-mcp`), for a model called
from this process, where that server would need a binary, a root token in its
environment and could not be limited. Not every input of the server is offered,
and one not offered is refused by name. `core/agent-fields.ts` holds each
input's schema, type and check in one record, tied to the public type by the
compiler. A failure is an answer (`{ error: { kind, detail } }`); only the
caller's own `signal` and a fault of the SDK throw. Every answer is bounded.
`folder` refuses paths outside it and any symbolic link below it, checked with
one `stat` per part, and drops `exec`. It is not a wall against a program in the
sandbox that makes a link between the check and the use.

**Secrets in print.** Tokens are `Redacted` values and clients keep the key in
private fields.

### Variables and secrets

Every value is encrypted on the caller's machine to the deployment's public key
(`core/seal.ts`: HPKE, bound to the workspace, name, version number, hosts,
`secret` and `inUrl`). The API stores what it cannot read. The package exports
no way to encrypt or decrypt by hand.

| File                  | Holds                                                |
| --------------------- | ---------------------------------------------------- |
| `core/env-rules.ts`   | What is refused before anything is sent              |
| `core/env-seal.ts`    | Turning checked variables into what the API takes    |
| `core/node-key.ts`    | Fetching the public key and checking it did not move |
| `core/env.ts`         | `sandbox.env`                                        |
| `core/env-groups.ts`  | `beyond.envGroups`                                   |
| `core/default-app.ts` | The default project's ID                             |

- **The default project** is the reserved app named `default`. The API creates
  it with each new workspace. Older workspaces may first get it when creating
  a sandbox or volume without an explicit project. The client looks up its ID
  once for builds, env groups and sandbox creates that reference a group when
  the caller omits `appId`. A plain sandbox create needs no client lookup.
- **Refused first.** A call with a mistake sends nothing. No message repeats a
  value, or a field or host that could be one.
- **A setting that looks like a key** is refused only for a recognised format
  (provider prefixes, AWS access key IDs, private keys, JWTs, connection strings
  with a password). A long random string is as often a commit, a digest or an ID.
- **Which key, which workspace.** Workspaces can share a key, and a value is
  bound to the workspace the API names, so both are checked. With `nodeKey` or
  `BEYOND_NODE_KEY`, only that whole key, and the workspace only against
  `tenantId`: pass both where nothing is remembered. Otherwise the first key and
  workspace seen for an API address and `tenantId` are kept in
  `~/.beyond/node-keys/`, one owner-only file each, and another of either is
  `node_key_changed`. Only "no such file" means nothing is remembered; a file or
  folder that cannot be looked at, read or trusted is an error. With no home, or
  one that cannot be written (a read-only container), the client remembers both
  while it lives and **nothing checks the first answer**.
- **Same bytes on retry.** Encrypting twice gives different bytes, which the API
  treats as a different request. One call's retries resend one body, and a
  client keeps the sealed values of its last 64 idempotency keys. Another process
  cannot repeat them.
- **Version numbers** are `bigint`. The API's JSON integers are read and written
  digit for digit (`parseExact`, `encodeJson`).
- **Env writes are not retried** after a lost reply: the repeat would be refused
  although the write happened. The error says the reply was lost; read `list()`.
- **When it applies.** Only a secret the sandbox already had keeps its
  placeholder, so only that reaches a running program. A new name and any
  setting wait for a restart.

Limits: a compromised program can still use a secret on its allowed hosts, and
root on the machine running the sandbox can read it.

A handle from `list` has no URLs or traffic token, because the API's list leaves
them out; reading one throws until `refresh()`.

## End-to-end tests

```
scripts/e2e.mts ─> node:test, one process, every file at once
                     │  e2e() (ts/e2e/kit/test.ts)
                     ├─ admission: a test starts when its sandboxes are free
                     ├─ ledger: every client of a test sends through it, so what
                     │          the API says it made is deleted afterwards
                     └─> e2e-report.json ─> operations no test called
```

The kit learns what to clean up from the traffic, not from the test. The same
door refuses, before sending, a sandbox without a short ttl and the test's
label, and a template or group without a name that `e2e:sweep` can find: its
name carries the run and the time. The snapshot under a template is found by the
template's name, so a test cannot take a snapshot without one.

With `SDK=python` or `python-sync` the same tests drive `beyond_sdk`:

```
test file ─> stand-in (kit/python) ─ a line of JSON a message ─> py/e2e/driver.py
                 │                                                  │ public calls
                 └─ the client's fetch <─ each request, from a transport ┘
```

The test's `fetch`, and so the ledger, sees every request. Both bodies are pulled
a chunk at a time, so a test can cut or slow a response: from Python to the
`fetch`, and from what the `fetch` gave back into the SDK. The driver ends when
its input does, which the runner's `after` hook closes after the last test.

Python's sandbox requests are made by `beyond-execd`, which takes no
`http_client`, so the driver catches them where `httpx2` sends them
(`intercept` in `py/e2e/relay.py`). A user's `http_client` does not see them: a
test's `fetch` is more than a Python program gets.

A full run fails when an operation the SDK sends was never called: each one
`specs/coverage.json` lists fields for, the sandbox's included.

`check:ts` also compiles every `@example` of the public types
(`scripts/examples-check.mts`), with the names an example takes from around it
declared once, and every `ts` block of `ts/GUIDE.md`.
`ts/examples/agents/` uses agent libraries, so it is a private package with its
own lockfile: the SDK's own install does not carry them. `check:examples` builds
the SDK, installs that package and checks the examples against the build. Their
declarations do not pass our settings, so its `tsconfig.json` skips them.

## Docs for agents

`ts/GUIDE.md`, `ts/SECURITY-LIMITS.md` and `ts/llms.txt` ship in the package.
`llms.txt` is generated (`ts/tools/generate/docs.mts`) from the public types and
the compiled examples. The generator resolves every call in every example, and
fails when a public method is called by none, so a new method needs an
`@example`. `check:ts` fails on a stale file.

## Where it runs, and how fast

`test:runtimes:ts` installs the packed package in an empty project and runs
`ts/e2e/runtimes/scenario.ts` on each Node line, Bun, `workerd` and the Edge
Runtime, against real Beyond. It also loads the package in a web page, in a
Chromium already on the machine, to see it refused with nothing sent. It fails
when a runtime differs from what the README says. `speed:ts` times the first command and each command, beside the
same requests made with bare `fetch`.

## Checks

All checks are mise tasks run by hand. `scripts/` runs on Node directly, with no
build step, under the same strict compiler settings as the package. The linter
refuses `any`, type assertions and non-null assertions;
`scripts/ignore-comments.mts` refuses comments that turn a checker off.
`scripts/npm-policy.mts` needs no install and asks the npm registry for the
publish date of each locked version.

## Python

`py/` holds `beyond-sdk`: `Beyond` and `AsyncBeyond`; `Sandbox` with commands,
files, copies, jobs, terminals and logs; snapshots, volumes,
templates and builds; limits, support requests, stored logs, variable events, connections and env
groups; `beyond.api`, `Pager`, the errors and sealing. The public shape is in
[py/DESIGN.md](py/DESIGN.md).

`Sandbox`, `Snapshot`, `Volume`, `Template` and `Build` use a default client made
on first use from the environment. `beyond.sandboxes` and its four siblings are
the same classes bound to that client, and a handle stays on the client that made
it (`_async/default_client.py`).

The node key is fetched once per client and remembered in the same file, with
the same name and bytes, as TypeScript's (`~/.beyond/node-keys/`): a default port is left out, an IPv6 host
is written in its short form for the name, and a symbolic link where the file
belongs is refused. Sandbox and
env group variables are sealed by one path (`_async/sealing.py`), and both send
once more when the key was replaced.

Every wait has one time limit, and every request and pause of it is bounded by
what is left (`_async/polling.py`, `_async/unfinished.py`), so neither client holds a read past it.
Following a build's output is bounded the same way by the async client; the sync
one cannot cut off a read on its way, so under a `wait_timeout` it asks the
builder for a heartbeat every second and can end that much late. Cancelling a
`create` or `fork`, or Ctrl-C, deletes what it made within 10 seconds, and the
delete at the end of a `with` block is run the same way, so that a timeout,
cancel or Ctrl-C does not cut it off; what could not be deleted is a
`BeyondCleanupWarning`.

A running build's output is read from its builder with `httpx2`, with a
short-lived exec token sent only to the builder's own address, and then from the
stored copy. A line of it over 1 MiB is refused.

Ctrl-C raises in the main thread only, and can leave a lock of the HTTP library
taken for good. So the sync client keeps one `httpx2.Client` for the main thread
and one for all others, and marks each entry into the library until it ends
cleanly (`_io_sync.py`). A client whose call was interrupted is dropped, never
closed, and its socket is closed under the library. A client given as
`http_client` is used as it is.

### Commands and files

`beyond-execd`, pinned to one version, speaks the protocol inside a sandbox. It
asks `_async/front.py` before every attempt where to send it and with which
token, and again after a 401, 403, 409 or 503. The rules are TypeScript's
(`ts/src/core/guest.ts`), and the decisions are pure functions in
`_http/front.py`:

- One command token is kept until it is refused or nearly over, and one request
  for it is in flight however many commands wait. A 401 gets one new token.
- A 403 reads the sandbox again, and the request is sent again only if the
  traffic token changed.
- A 503 ran nothing: it is asked again for up to 30 seconds, and the API is
  asked why every 5. A paused, deleted or failed sandbox says so at once.
- A request that can be sent only once waits first, on a probe that changes
  nothing, until the sandbox takes requests.

What the front raises reaches the caller as it is, so it raises only
`BeyondError`, which the engine never takes for one of its own. Errors of the
engine become ours at the edge of each call. A missing route is
`NotOfferedError`; as in TypeScript, the daemon's version is not asked for first.

What the engine does not do for a copy, the SDK does: `download` makes a file or
a folder beside its place and moves it in (`_local_files.py`). The engine keeps
names from the sandbox inside the folder, refuses pipes and devices, and counts
`max_bytes` as the bytes arrive; the SDK only sets the default of 64 MiB.

### Module map

Under `py/src/beyond_sdk/`. Imports are absolute and have no cycles.

| Where                | Holds                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `_models/`           | What a program reads and passes, a module for each subject: classes, options, wire parsers.     |
| `_http/`             | Requests and answers as values: `settings`, `auth`, `environment`, `retry`, `answer`, `front`.  |
| `_sealing/`          | `env_vars` checks, `seal`, the node key's decisions and the file that remembers it.             |
| `_async/`            | The client, by hand: a module for each handle.                                                  |
| `_async/sandbox`     | The sandbox classes. `sandbox_start`, `_fork`, `_status`, `_update`, `_delete`, `_access` do.   |
| `_async/front`       | Gives `beyond-execd` an address and token for each request, and says what a refusal means.      |
| `_async/guest`       | One sandbox's engine client, and the turning of its errors into ours.                           |
| `_async/commands`    | `exec`, `shell` and `stream`.                                                                   |
| `_async/jobs`        | `sandbox.jobs`. `_async/job` is the handles; `_async/job_start` a failed or interrupted start.  |
| `_async/live_logs`   | `sandbox.logs`, `count_logs`, `log_fields`. (`_async/logs` is the logs the API keeps.)          |
| `_async/files`       | `sandbox.files`. `_async/transfers` is `upload` and `download`.                                 |
| `_command_checks.py` | A command's arguments and result. `_job_checks.py` is a job's.                                  |
| `_engine_errors.py`  | Each error of `beyond-execd` and ours for it (`tools/engine_errors.py` holds it complete).      |
| `_local_files.py`    | This machine's side of a download: made out of sight, then moved into place.                    |
| `_sync/`             | Generated from `_async/`.                                                                       |
| `_generated/`        | Wire types, from `specs/`.                                                                      |
| top level            | What the rest shares: argument checks, time limits (`_deadline.py`), cleanup, `_base_error.py`. |

`_models/`, `_http/` and `_sealing/` serve both clients, so none of them imports
`asyncio`, `_async/`, `_sync/` or the two I/O modules (`tools/policy.py`). The
only file any of them touches is the node key's (`_sealing/pin_file.py`).

A `sandbox_*` module takes the handle it works on, typed by the protocol in
`_async/sandbox_handle.py`, and a factory where it makes one, so none imports
`_async/sandbox.py`.

The client is written once, in `_async/`. `tools/sync_twin.py` rewrites it token
for token into `_sync/`, and fails on a name it has no sync spelling for. What
differs between the two is in `_io_async.py` and `_io_sync.py`. What has no I/O
is written once, outside both.

`tools/generate` writes the `msgspec` types, one error class per code and the
`api` methods from `specs/`. The error codes and which are retryable must match
`ts/src/core/hints.ts`, or generation fails. A field that holds a secret does not
show in the type's `repr`; `tools/generate/hidden.py` says which, and a field
that looks as if it might and is not listed there stops the generator. Of the
sandbox's types only those in its `GUEST` list are generated.

`delete` of a volume, snapshot, template or build waits for sandboxes that are
being deleted, as TypeScript's does (`_async/delete_when_free.py`). Every kind has
`delete()` on its handle and `delete_by_id(id)` on its class.

A hint or message that names a call writes it as the program would: on the class
for the default client, on the client otherwise, with the `Async` names in async
code (`_call_names.py`).

An uncaught error prints its hint, code, request ID and, for a failed command or
build, the exit code and end of output as exception notes (`_base_error.py`).
Handles are made only by the SDK: their constructors take a `Never`
(`_handle.py`), and `_from_sdk` builds them. Words the API may add to are
`Literal` unions with `"unknown"`, beside the class that uses them (the three
that errors carry are in `_literals.py`). `create` and `fork` end with an
overload that takes `**unknown: Never`, so that pyright names a misspelt
argument.

A redirect is refused, the API key is added only as a request leaves, and a
transport error is raised without its frames, as is an interrupt that lands in a
request, in sealing or in the check of `env_vars`. A plain `http://` address goes through no proxy, and a
proxy or certificate setting that cannot be used is a `BadInputError` naming it
(`_http/environment.py`). An answer is read up to 64 MiB decompressed, and one
compressed twice is refused. A connection that was never made is not reported as
a change that may have happened.

The async client keeps one set of connections for each event loop, and closes it
on that loop: on `aclose()`, when the loop shuts down (`asyncio.run` does this as
it ends) or when the client is collected. The sync client closes its own at exit.
A forked child drops its parent's connections without closing them, and finds
every lock of the SDK free: each pool and lock registers with `_after_fork.py`.

The sync client cannot cut off a blocking call, so a time limit bounds each
connect, write and read, and the whole between reads of a body. A body that drips
ends within twice the limit; headers that drip are bounded only by their size.

`mise run check:py` checks it: types, public names that can all be imported and
have a known type, with annotations that resolve at run time, docstrings and
their examples (`tools/docstrings.py`), format and lint of the package, the
tools and the examples (imports are absolute), wrong programs that four checkers
must refuse, the examples but for those that wait for jobs, terminals and live
logs (`tools/examples.py`), an error of ours for each of the engine's, generated
code, coverage and dependencies.

| Package        | Why                                                               |
| -------------- | ----------------------------------------------------------------- |
| `httpx2`       | Sync and async HTTP, proxies, system certificates.                |
| `anyio`        | Used by `httpx2`; the floor keeps a release with an advisory out. |
| `msgspec`      | Checks each response against its type and ignores new fields.     |
| `pyhpke`       | Seals secrets (HPKE) as the TypeScript SDK does.                  |
| `beyond-execd` | Commands and files in a sandbox. Pinned exactly; has native code. |

## Dependencies

At run time:

| Package                  | Why                                                                      |
| ------------------------ | ------------------------------------------------------------------------ |
| `@beyond.dev/execd`      | The protocol inside a sandbox: commands, files, jobs and logs.           |
| `@hpke/core`             | HPKE (RFC 9180) with X25519 and HKDF on WebCrypto.                       |
| `@hpke/chacha20poly1305` | The cipher, which WebCrypto on Node 22 does not have.                    |
| `tr46`                   | Judges `xn--` host names the same way on every runtime, as the API does. |

Our own `@beyond.dev/*` packages are exempt from the three day age rule.
For development:

| Package                                          | Where                | Why                                                             |
| ------------------------------------------------ | -------------------- | --------------------------------------------------------------- |
| `typescript` 7                                   | `ts`                 | The compiler our users run.                                     |
| `tsdown`                                         | `ts`                 | Builds the ESM output and type declarations.                    |
| `oxlint`                                         | `ts`                 | Linter that can refuse `any` and type assertions.               |
| `oxlint-tsgolint`                                | `ts`                 | Lets it see types, to catch `any` that leaks in from a library. |
| `@types/node` 22                                 | `ts`, generator      | Types for the oldest Node we support.                           |
| `@types/tr46`                                    | `ts`                 | `tr46` ships no types.                                          |
| `ai`                                             | `ts/examples/agents` | Compiles its agent example.                                     |
| `@anthropic-ai/claude-agent-sdk`                 | `ts/examples/agents` | Compiles its agent example.                                     |
| `@anthropic-ai/sdk`, `@modelcontextprotocol/sdk` | `ts/examples/agents` | Peers of the line above, which its types need.                  |
| `langchain`, `@langchain/core`                   | `ts/examples/agents` | Compiles its agent example.                                     |
| `zod`                                            | `ts/examples/agents` | That library takes tools as zod schemas.                        |
| `openapi-typescript`                             | `ts/tools/generate`  | Turns an OpenAPI document into types.                           |
| `typescript` 5                                   | `ts/tools/generate`  | The generators need its API, which 7 lacks, so own lockfile.    |
| `@cloudflare/workerd-*`                          | `ts/tools/runtimes`  | The Workers runtime itself. `wrangler` needs install scripts.   |
| `@edge-runtime/vm`                               | `ts/tools/runtimes`  | Vercel's Edge Runtime.                                          |
| `rolldown`                                       | `ts/tools/runtimes`  | Bundles the scenario as a deploy would.                         |
