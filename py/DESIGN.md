# Python public shape

The capabilities, behaviour, error codes, defaults and limits are those of the
TypeScript SDK. The signatures are what a Python programmer would expect.

What runs inside a sandbox (commands, files, jobs, terminals, live logs) goes
over `beyond-execd`, the client for the daemon in a sandbox. Every example in
[examples/](examples) type-checks.

## Packages

| Install        | Import         | Holds                                                             |
| -------------- | -------------- | ----------------------------------------------------------------- |
| `beyond-sdk`   | `beyond_sdk`   | The SDK. Pure Python.                                             |
| `beyond-execd` | `beyond_execd` | The client for the exec daemon in a sandbox. Carries native code. |

`beyond-sdk` pins one exact version of `beyond-execd`. The import name is
not `beyond`: an unrelated package on PyPI already installs a module of that name.

## The shape, by job

`async` form shown where the two differ only by `await`. Every class has a sync
and an `Async` twin: `Sandbox` / `AsyncSandbox`, `Beyond` / `AsyncBeyond`.

```python
# start
Sandbox.create(*, name, app_id, labels, vcpus, memory_mb, env_vars, http_ports,
               ttl, idle_ttl, private_networking, public_traffic, outbound,
               volumes, idempotency_key, wait_timeout,
               repo | snapshot_id | template) -> OwnedSandbox   # at most one source
Sandbox.connect(id, *, wait_timeout) -> Sandbox
Sandbox.list(*, labels, app_id, snapshot_id, volume_id, name, status, order) -> Pager[Sandbox]

# run
sandbox.exec(command, *, cwd, env, stdin, timeout, check) -> ExecResult
sandbox.shell(script, *, cwd, env, stdin, timeout, check) -> ExecResult
sandbox.stream(command, *, cwd, env, timeout) -> ContextManager[Iterable[Frame]]
sandbox.jobs.start(command, *, pty, id, cwd, env, stdin, hold) -> PipedJob | PtyJob
job.output(*, text) / wait(*, check, timeout) / collect(*, text, check, max_bytes)
job.wait_for_output(str | re.Pattern, *, timeout)

# files
sandbox.files.read / read_bytes / open / write / stat / list / search / delete
sandbox.upload(sources, remote_dir) / download(remote_path, local) -> Transfer

# look
sandbox.logs(*, query, job, since, until, tail, limit, context, follow, cursor,
             before, run, stream, all_scopes, busy_timeout, on_reconnecting)
sandbox.count_logs / stored_logs / log_fields / metrics / events / activity
sandbox.engine                          # the engine's own client

# keep, stop, copy
sandbox.pause() / resume() / restart() / update(...) / delete()
sandbox.fork(*, count, mode, ...) -> Forks
sandbox.snapshot(*, template, tags, note, mode, startup) -> Snapshot
```

## Every TypeScript call beside its Python one

Rules that apply to every row, so the table does not repeat them:

| TypeScript                          | Python                                                             |
| ----------------------------------- | ------------------------------------------------------------------ |
| `camelCase`                         | `snake_case`                                                       |
| An options object                   | Keyword-only arguments                                             |
| `fooMs`, `fooSeconds`               | `foo`: seconds as a `float`, or a `timedelta`                      |
| `Date`                              | `datetime` with a time zone                                        |
| `number \| null` meaning "no limit" | `math.inf`; `None` is the same as leaving it out                   |
| `signal: AbortSignal`               | Async: cancel the task. Sync: Ctrl-C                               |
| `await using x`                     | `with x:` / `async with x:`                                        |
| `for await (const x of pager)`      | `for x in pager` / `async for x in pager`; `pager.page(after=...)` |
| `bigint`                            | `int`                                                              |

Calls. `*` marks a row whose name or shape differs beyond those rules, so the
shared end-to-end tests need an adapter entry for it.

| TypeScript                                           | Python                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| `Sandbox.create / connect / list`                    | `Sandbox.create / connect / list`                                  |
| `sandbox.refresh`, `.state`                          | same                                                               |
| `sandbox.exec(cmd, args, opts)`                      | `sandbox.exec([cmd, *args], ...)` `*`                              |
| `sandbox.shell / stream`                             | same; `stream` is a context manager `*`                            |
| `sandbox.jobs.start / get / resume`                  | same; `terminal: {cols, rows}` is `pty=PtySize(...)` `*`           |
| `jobs.list / scope / removeEnded / wipe`             | `list / scope / remove_ended / wipe`                               |
| `jobs.name`                                          | `jobs.scope_name` `*`                                              |
| `job.mark`                                           | none: `job.cursor` carries it, `info().mark` reads it `*`          |
| `job.output / wait / info`                           | same                                                               |
| `job.collect({ encoding: "utf8" })`                  | `job.collect(text=True)` `*`                                       |
| `job.waitForOutput`                                  | `job.wait_for_output`                                              |
| `job.kill / sendSignal / remove / keep`              | `kill / send_signal / remove / keep`                               |
| `job.markSeen`, `job.stdin`, `job.resize`            | `mark_seen`, `job.stdin`, `job.resize`                             |
| `job.stdin.end()`                                    | `job.stdin.close()` `*`                                            |
| `waitForOutput` resolves with nothing                | gives the string, or the `re.Match` `*`                            |
| `files.read / readBytes`                             | `files.read / read_bytes`                                          |
| `files.readStream`                                   | `files.open`, a context manager of `bytes` `*`                     |
| `files.write / stat / list / search / delete`        | same                                                               |
| `sandbox.upload / download`                          | same                                                               |
| `sandbox.logs(opts)`                                 | same; a context manager and an iterator `*`                        |
| `countLogs / logFields / storedLogs`                 | `count_logs / log_fields / stored_logs`                            |
| `sandbox.metrics / events`                           | same                                                               |
| `sandbox.env.list / set / delete`                    | same                                                               |
| `env.setAll`                                         | `env.set_all`                                                      |
| `sandbox.connections.list / link / unlink`           | same                                                               |
| `sandbox.url / previewUrl`                           | `url / preview_url`                                                |
| `sandbox.trafficAccessToken`                         | `traffic_access_token()`, a `Secret` `*`                           |
| `sandbox.update / pause / resume / restart / delete` | same                                                               |
| `sandbox.activity / fork / snapshot`                 | same                                                               |
| `sandbox.engine`                                     | same; `AsyncEngine` / `Engine`, raising its own errors             |
| `execToken / revokeExecTokens`                       | `exec_token / revoke_exec_tokens`                                  |
| `sshCertificate`                                     | `ssh_certificate`                                                  |
| `Snapshot.get / list`                                | same                                                               |
| `snapshot.refresh / delete`                          | same                                                               |
| `addTag / removeTag / setTags / setTemplate`         | `add_tag / remove_tag / set_tags / set_template`                   |
| `Volume.create / get / list`                         | same                                                               |
| `volume.update / delete`                             | same                                                               |
| `Volume.delete(id)`                                  | `Volume.delete_by_id(id)` `*`                                      |
| `Template.delete(id)`                                | `Template.delete_by_id(id)`, `template.delete()` `*`               |
| none                                                 | `delete_by_id(id)` on `Sandbox`, `Snapshot` and `Build`            |
| `Template.build / get / list / delete`               | same                                                               |
| `template.update`                                    | same                                                               |
| `Build.start / get / list`                           | same                                                               |
| `build.wait / follow / retry / delete / refresh`     | same                                                               |
| `beyond.envGroups.*`                                 | `env_groups.list / get / replace / set_all / set / unset / delete` |
| `envGroups.set / unset(name, key, …)`                | `set(name, key=, variable=)`, `unset(name, key=)` `*`              |
| `beyond.envEvents.list`                              | `env_events.list(group_id= \| sandbox_id= \| session_id=)` `*`     |
| `beyond.connections.*`                               | `connections.list / get / set_webhook_secret(id, secret=)`         |
| `beyond.logs.search / count`                         | `logs.search / count`                                              |
| `beyond.limits.list / get`                           | same                                                               |
| `beyond.supportRequests.create(message, {limit})`    | `support_requests.create(message, limit=, requested=)`             |
| `beyond.api.GET("/v1/apps")`                         | `beyond.api.apps.list()` `*`                                       |
| `new Beyond(options)`                                | `Beyond(...)`                                                      |
| `isBeyondError(e, "not_found")`                      | `except NotFoundError` `*`                                         |

## Types of `beyond-execd`

A frozen type of the engine that reads as this package's own would is
re-exported. A handle that sends requests is ours, since its
failures are. One that needs our words, or that the other calls must agree with,
gets our own.

| Type                                   | Here        | Why                                                                                                |
| -------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------- |
| `Stdout`, `Stderr`                     | re-exported | Frozen, one field of bytes, nothing to rename.                                                     |
| `ShellExit`, `Exit`, `Killed`          | re-exported | Frozen facts about a process, which a `match` takes apart.                                         |
| `TimedOut`, `Frame`, `Process`         | re-exported | The rest of what a stream gives and what its frames name.                                          |
| `Transfer`, `SkippedLink`              | re-exported | Frozen counts of a copy, the same for a file and a folder.                                         |
| `WriteData`, `LocalPath`               | re-exported | What `write` and `upload` take: a copy of the union could drift from what the engine accepts.      |
| Its `ExecResult`                       | ours        | Ours has text, `killed` and `hint`, and `CommandFailedError` carries it.                           |
| Its `FileStat`                         | ours        | With `etag=True` the etag must be a `str`, not `str \| None`, which takes a type of its own.       |
| Its file entry, listing, search result | ours        | Paths here are joined to the folder asked about, to pass back to `read`, and the limits are named. |
| Its errors                             | ours        | Every failure is a `BeyondError`, with the engine's error as its cause.                            |
| `Chunk`, `Collected`                   | re-exported | Frozen output of a job, generic over `bytes` and `str`, with `stdout` and `stderr`.                |
| `JobEnd`, `JobExited`, `JobKilled`     | re-exported | How a job ended, as a union that a `match` takes apart.                                            |
| `JobLost`, `JobInfo`, `JobList`        | re-exported | Frozen facts about jobs, with nothing to rename.                                                   |
| `JobState`, `SignalName`, `Gaps`       | re-exported | Closed words that a signature takes or a result gives.                                             |
| `PtySize`, `PtyInfo`, `Notify`         | re-exported | Small frozen values a call takes; `Notify` keeps its token out of its `repr`.                      |
| `Survivor`, `StdinWritten`             | re-exported | Frozen answers of `kill`, `wipe` and `stdin.write_at`.                                             |
| `LogEntry` and its five classes        | re-exported | Frozen entries that narrow on `type`.                                                              |
| `Reconnecting`                         | re-exported | What `on_reconnecting` is given.                                                                   |
| `AsyncSandbox`, `Sandbox`              | re-exported | As `AsyncEngine` and `Engine`, the type of `sandbox.engine`.                                       |
| Its jobs, job handles, stdin, output   | ours        | Errors, argument checks, `outcome_unknown` for a lost change, and our error for `check`.           |
| Its log stream                         | ours        | Errors as ours, and `hint` when a read holds no line.                                              |
| Its `LogField`, `LogCounts`            | ours        | As TypeScript's; counts are the same types `beyond.logs.count` gives.                              |

A `timeout` over, a command that fails under `check` and a result that may or may
not have happened are all errors of this package. Cancelling a command, or
Ctrl-C, does not prove that it did not run.

## Jobs and live logs

The engine alone reconnects: a job's output goes on from its offset and a followed
log from its cursor. The SDK sends nothing again. A start that Ctrl-C or a task
cancel interrupts is heard out and the job stopped, as TypeScript's aborted start
is. With the caller's own `idempotency_key` nothing is stopped: an earlier call may
have started the job, and the same key gives it back. `max_bytes` of `collect` is this package's cap (16 MiB). `stdin.write` sends
input of any size in pieces, so two large writes at once can mix.

## Guide rules not followed

- `files.write(path, data)`, `upload(sources, remote_dir)` and
  `download(remote_path, local)` take two values in positions that can both be
  strings. Each reads as `cp` and `Path.write_text` do, from the source or the
  target to the other, and the examples are written so.
- The async calls that take `timeout` take it as an argument, where `asyncio`
  would have the caller wrap them: it ends the command in the sandbox, which a
  cancelled task does not.

## Choices that break a habit

- **`exec`, not `run`.** The TypeScript SDK and the API say `exec`. A newcomer
  may guess `run`.
- **`env_vars`, one mapping.** A secret is
  `{"value": ..., "allowed_hosts": [...]}`, a setting is
  `{"value": ..., "secret": False}`, a shared one is `{"from": ...}`. A bare
  string is a type error. There is no separate `env=` or `secrets=`.
- **A connected sandbox is not a context manager.** `create` returns
  `OwnedSandbox`, which deletes on leaving the block. `connect` and `list` return
  `Sandbox`, so `with Sandbox.connect(...)` does not type-check.
- **A command is one list, as in `subprocess.run`.** `exec`, `stream` and
  `jobs.start` take `list[str] | tuple[str, ...]`, never `Sequence[str]`: a `str`
  is a sequence of strings in Python, so `exec("ls -la")` would check. A `str`
  that arrives anyway is refused before anything is sent, and the error names
  `shell`.
- **Never two strings side by side in positions.** They swap without a checker
  seeing it: a swapped webhook secret would go into a URL. From the second on
  they are keyword only, in `beyond.api` too. The three file calls above are the
  exception.
- **An option that does not exist is a `TypeError`,** as Python has it, and not
  `bad_input`.
- **A failing command does not raise.** `check=True` raises
  `CommandFailedError`.

## Errors

One base, `BeyondError`, with `code`, `hint`, `retryable`, `status`,
`request_id`, `idempotency_key`, `sandbox_ids` and `snapshot_id`. One subclass
per error code, generated, so `except NotFoundError:` works and each subclass
has its own extra fields. `BadInputError` is also a `ValueError` and
`TransportError` a `ConnectionError`. `str(error)` is the message; what to do next, the
code, the request ID and a failed build's exit code and output are exception
notes, so an uncaught error prints them. `CommandTimeoutError` and `WaitTimeoutError` are also
the builtin `TimeoutError`. A code this version does not know raises
`UnknownCodeError` and keeps the API's spelling.

## Sync and async

The async client is written by hand. The sync one is generated from it by a
token-for-token rewrite, committed, and checked for drift. Running the async
code on a background thread was tried and rejected: a forked child hung, and
after Ctrl-C the server never saw the connection close.

Only `asyncio` is supported. It does not work under `trio` today.

## Resources and cancellation

- `async with AsyncSandbox.create() as sandbox:` works, and so does
  `await AsyncSandbox.create()`. `create` and `fork` return something that is
  both awaitable and a context manager.
- Cancelling an awaiting task, or Ctrl-C in sync code, closes the connection.
- If that happens during `create` or `fork`, the SDK deletes what it made,
  shielded from the cancellation and bounded at 10 seconds. The delete at the
  end of a `with` block runs the same way.
- Ctrl-C can land inside the HTTP library between a lock being taken and the
  block that releases it. So in sync code the main thread, the only one it raises
  in, has connections of its own, all other threads share a set, and a client
  that a call was interrupted in is dropped, not closed, for a new one. A client
  given as `http_client` is never replaced: an interrupt can leave it locked.
- Ctrl-C that lands as the exit of a `with` block begins, before its delete is
  under way, deletes nothing: the sandbox lives to its time limit, and nothing in
  Python can close that.
- A forked process must not reuse the parent's connections:
  `os.register_at_fork` drops the pool in the child.
- `delete()` of a volume, snapshot, template or build held only by sandboxes that
  are being deleted waits for them, for at most 60 seconds. One held by a sandbox
  that stays is refused at once.

## Client and settings

`Beyond(api_key=, base_url=, tenant_id=, node_key=, accept_new_node_key=,
max_retries=2, request_timeout=, http_client=, on_request=, on_response=)`.
`max_retries` is an `int`. Everywhere, `None` means left out, and `math.inf`
means no limit (`ttl`, `idle_ttl`, `wait_timeout`, `request_timeout`). `create`
refuses a `None` `template` or `snapshot_id`, which would make a blank sandbox.
The classes (`Sandbox`, ...) use a default client made on first use from
`BEYOND_API_KEY`, `BEYOND_BASE_URL` and `BEYOND_NODE_KEY`. Certificates and
proxies come from the operating system and the usual proxy variables.

`AsyncBeyond` keeps one set of connections for each event loop, so one client can
serve several threads and many `asyncio.run` calls. `aclose()` closes the running
loop's; the others close when their loops shut down. A sync client's close at
exit.

A sync call cannot be cut off while it blocks. Its time limits bound each
connect, write and read, so a server that drips its headers can pass them. The
async client's limits are exact.

## What the types prevent

A wrong field or option name, two sandbox sources at once or a `None` one,
writing an `id` or `name`, `vcpus` on a memory
fork, a bare-string variable, `with` on a connected sandbox or an async one, a
forgotten `await`, `resize` on a job with no terminal, a setting given
`allowed_hosts`.

Not expressible: an empty `allowed_hosts`, an empty `labels` filter, and a
`datetime` with no time zone. All are refused when the program runs. A bare
`AsyncSandbox.create()` or `sandbox.fork()` that is never awaited passes the
checkers; Python warns when it runs.

`create` and `fork` name a misspelt argument in pyright and ty; mypy and pyrefly
say only that no overload matches.

Narrow a job with `isinstance(job, PtyJob)`. `if job.terminal:` does not narrow
in pyright or pyrefly.

## How it reads

The sources are the Google Python style guide, PEP 8, PEP 257 and the typing
project's guide for library authors.

- Every public class, method, function and property has a docstring: a summary
  line, then what a caller cannot guess. `Args:` names every parameter and says
  what leaving it out does; `Returns:` unless the summary says it; `Raises:` for
  the errors a caller handles. The main calls have an example.
- The sync copy never speaks of `await`, tasks or cancelling, in any docstring
  or comment. `tools/sync_twin.py` leaves out a paragraph that starts "With
  `asyncio`,".
- Text written by hand never states a limit or default that the API decides,
  since the API may change it. It says "the API's default", or where the API
  gives the number (`beyond.limits`, an error's `max`). Numbers the SDK decides
  are stated. Generated text is the API document's.
- `tools/docstrings.py` fails on a public name with no docstring, a parameter
  `Args:` lacks or names that is gone, async words in the sync copy, and an
  example that does not type-check. `beyond.api`'s words come from the API's
  document; what it says nothing about is listed in `tools/spec_gaps.txt`.
- Imports are absolute, in generated code too. A function is about 40 lines,
  and the linter caps its statements and branches.
- A signature shows a public alias (`Ports`, `VolumeMounts`, `Strings`) where
  the union of list and tuple would read as `builtins.list` in `help()`.
- Every public annotation resolves with `typing.get_type_hints`
  (`tools/public_names.py`).
- The linter holds the docstring convention, naming, import, size, argument and
  performance rules, in `src`, `tools` and `examples`. Each rule left off has
  its reason in `pyproject.toml`.

Guide rules broken on purpose:

| Rule                                                         | Here, and why                                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Lines of 80 (Google) or 79, prose 72 (PEP 8)                 | 100: typed signatures at 80 break into one word a line                             |
| Import modules, not names (Google 2.2)                       | Names are imported, as typed libraries do                                          |
| A summary is a command (PEP 257)                             | Public ones are. A private helper is often named by what it returns                |
| `__init__` has its own docstring (PEP 257)                   | The class docstring holds `Args:`, which is what `help()` and a hover show         |
| No builtin names (PEP 8, Google 2.1)                         | `id`, `list` and `TimeoutError` are what a user expects                            |
| `classmethod` only to construct (Google 2.17)                | `list` and `delete_by_id` also act on the class, through the client it is bound to |
| Exception messages are short and built by the class (TRY003) | An error's sentence is written where it is raised                                  |
| `Raises:` lists every exception raised (DOC501, DOC502)      | It lists what a caller handles: errors raised further down, and not misuse         |

## How it is laid out

The module map is in [ARCHITECTURE.md](../ARCHITECTURE.md#module-map). What
decides where something goes:

- A type a program reads or passes is in `_models/`, in the module of its
  subject, with its options, its `Literal`s and the function that makes it from
  the wire. A reader who wants a build finds it in `builds.py`.
- A name says what the thing is to someone who has not read this file.
- Every public result is a frozen, slotted dataclass (a fork is a tuple of
  sandboxes) and every option type a
  `TypedDict`. Unions narrow on a `Literal` tag; `EnvVar` and `VolumeMount` have
  none, as the key that is there says which they are, and their members are
  `@final` so that checkers narrow on it. `tools/around.py` matches each union
  to the end.
- `_async/sandbox.py` is the one hand-written module far over 600 lines: it is
  the public calls with their overloads and docstrings. What they do is in the
  `sandbox_*` modules, as functions; there are no mixins.

## Generated types

A generator in this repo reads `specs/*.json` and writes the request and
response types, the error classes and the `api` methods. It emits no `Any`, no
cast and no ignore. A value the API sends stays a `str` in the generated types,
beside a `Known...` alias, so a new enum value does not break an old SDK. In public results it is a
`Literal` union that ends in `"unknown"`. A value you send is a closed
`Literal`. A token, key or certificate reads as a plain `str` and shows as
`[redacted]` when its type is printed.

Wire types are `msgspec.Struct` classes, so a misspelt field is an error in
every checker. Public results are hand-written frozen dataclasses.

`specs/coverage.json` already fails the TypeScript check when a spec gains an
operation, a field or an enum value. Python uses the same file.

## Python versions

3.11 to 3.15, plus free-threaded 3.14. 3.10 stopped receiving security fixes on
2026-10-01. 3.11 does so in October 2027.

## Dependencies

| Package   | Why                                                              |
| --------- | ---------------------------------------------------------------- |
| `anyio`   | Used by `httpx2`; the floor keeps a release with an advisory out |
| `httpx2`  | Streaming, sync and async, proxies, system certificates          |
| `msgspec` | Checks each response against its type and ignores unknown fields |
| `pyhpke`  | Seals secrets (HPKE with associated data) as TypeScript does     |

Two are open. `httpx2` is a newer continuation of `httpx`. `pyhpke` has had no
independent audit; `cryptography` has HPKE but no public way to pass associated
data, which the format needs.

## Supply chain

The npm rules, with uv:

| npm rule                       | Python                                                        |
| ------------------------------ | ------------------------------------------------------------- |
| Exact versions, lockfile       | `uv.lock` with hashes; `uv lock --check` in the check         |
| Nothing under 3 days old       | `exclude-newer = "3 days"`, off for our own packages          |
| No install scripts             | `no-build`: wheels only                                       |
| No Git, URL or local sources   | A check over `pyproject.toml` and `uv.lock`                   |
| Publish only from CI, approved | Trusted publishing with attestations, a protected environment |

The published package declares ranges, but for `beyond-execd`, which it pins
exactly.
`uv audit` runs in the check; it is still marked experimental.

## Deprecation

A deprecated name will carry `deprecated`, so checkers and editors show it, for
one minor release before removal. No name has been deprecated yet.
