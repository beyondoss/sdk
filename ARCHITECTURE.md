# Architecture

One public package per language. TypeScript is in `ts/` (`@beyond.dev/sdk`).
Python comes later. There are no npm workspaces.

```
specs/platform.json ─┐                      ┌─> ts/src/generated/ ─> ts/src/ ─> ts/dist/
specs/guest.json ────┼─> ts/tools/generate ─┘
specs/coverage.json ─┴─> scripts/coverage.mts (fails when a spec has something new)
```

## Specs and generated types

- `specs/platform.json` is the document served at `/openapi.json` by the Beyond
  API. `specs/guest.json` is the document of execd, the engine inside a sandbox.
  Both are byte copies.
- `generate:types` writes `platform.ts`, `guest.ts` and `names.ts`. The same
  input gives the same bytes, and `check:ts` fails on any difference.
- The platform document numbers component names that collide
  (`CreateRequestBody3`), and the numbers move. Those schemas, and the request
  and response wrappers, are written out where they are used.
- Public names come from the `name` of an operation in `specs/coverage.json`, and
  point at the operation, not at a schema. Code outside `generated/` uses
  `names.ts` or `paths["/v1/..."]`, never a numbered schema.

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
together. What runs it is in `ts/src/core/`. `ts/examples/` is compiled with the package.
`ts/type-tests/mistakes.ts` holds code that must not compile:
`scripts/type-mistakes.mts` fails unless each block is refused for the reason it
names.

## How the TypeScript client works

```
Beyond ── sandboxes, snapshots, limits, api ──┐
SandboxHandle ── lifecycle, fork, history ────┼─> api-client ─> Http ─> Beyond API
                                              │   (spec types)   (one door)
ExecAccess ── command token of one sandbox ───┘
```

Built: the client, errors, retries, paging, `beyond.api`, sandbox create,
connect, list, lifecycle, update, URLs, tokens and SSH certificates, fork,
snapshots, limits, metrics and events. Everything else in the public shape
throws `not_implemented`: variables and secrets, commands, files, jobs, logs,
terminals, connections, builds and templates.

**One door** (`core/http.ts`). Every API request passes it. The key goes to the
`baseUrl` host only, over HTTPS (plain HTTP for this machine only), and a
redirect is an error. Each request has a time limit, 60 s by default, plus the
25 s the API may hold a `wait=` request.

**Retries** (2 by default, honoring `Retry-After` up to 60 s):

| Request                                                                     | Sent again                                |
| --------------------------------------------------------------------------- | ----------------------------------------- |
| GET, PUT, DELETE                                                            | when the reply was lost or was 429 or 5xx |
| POST create, fork, restart, snapshot (they carry an `Idempotency-Key`)      | the same, with the same bytes             |
| POST exec-token, preview-token, ssh-cert, limit increase                    | the same                                  |
| any other POST, and PATCH                                                   | no                                        |
| anything the API refused before acting (rate, overloaded, node_unavailable) | yes                                       |

A generated sandbox name is derived from the idempotency key, so running a
program again with its own key sends the same request.

**Waiting.** Create, connect, snapshot and fork use the API's `wait=`; pause,
resume, restart and update poll, from 200 ms up to 2 s. Every wait has a limit,
10 minutes unless `waitTimeoutMs` says otherwise (`Infinity`: none), and then
throws `wait_timeout` with the sandbox and snapshot IDs known by then. A time
limit that is not above 0 is `bad_input` before anything is sent. A refusal is `action_refused` and a missed confirmation is
`action_timed_out`. A sandbox can be `active` a moment before its command
address answers: until then it replies 503 and runs nothing.

**Command tokens** (`core/access.ts`). Create asks for a 10 minute token while
it waits. A token in use is renewed 2 minutes before it ends, one request at a
time, by a timer that never keeps the program alive. It is sent only to an
address whose first label is the sandbox's ID and command port, over HTTPS.

**Secrets in print.** Tokens are `Redacted` values and clients keep the key in
private fields.

A handle from `list` has no URLs or traffic token, because the API's list leaves
them out; reading one throws until `refresh()`.

## Checks

All checks are mise tasks run by hand. `scripts/` runs on Node directly, with no
build step, under the same strict compiler settings as the package. The linter
refuses `any`, type assertions and non-null assertions;
`scripts/ignore-comments.mts` refuses comments that turn a checker off.
`scripts/npm-policy.mts` needs no install and asks the npm registry for the
publish date of each locked version.

## Dependencies

At run time:

| Package             | Why                                                                  |
| ------------------- | -------------------------------------------------------------------- |
| `@beyond.dev/execd` | The engine inside a sandbox: its types now, commands and files next. |

Our own `@beyond.dev/*` packages are exempt from the three day age rule.
For development:

| Package              | Where               | Why                                                             |
| -------------------- | ------------------- | --------------------------------------------------------------- |
| `typescript` 7       | `ts`                | The compiler our users run.                                     |
| `tsdown`             | `ts`                | Builds the ESM output and type declarations.                    |
| `oxlint`             | `ts`                | Linter that can refuse `any` and type assertions.               |
| `oxlint-tsgolint`    | `ts`                | Lets it see types, to catch `any` that leaks in from a library. |
| `@types/node` 22     | `ts`, generator     | Types for the oldest Node we support.                           |
| `openapi-typescript` | `ts/tools/generate` | Turns an OpenAPI document into types.                           |
| `typescript` 5       | `ts/tools/generate` | The generator does not run on 7, so it has its own lockfile.    |
