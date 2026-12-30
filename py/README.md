# beyond-sdk

**Give every idea, and every agent, its own sandbox.**

A sandbox is a Linux machine your code starts, uses and throws away. Run code in
it, fork it while it's running, save it, and start the next one from there.

```sh
pip install beyond-sdk   # or: uv add beyond-sdk
export BEYOND_API_KEY=…  # beyond.dev, under Settings → API keys
```

```python
from beyond_sdk import Sandbox

with Sandbox.create() as sandbox:
    result = sandbox.exec(["python3", "-c", "print(6 * 7)"])
    print(result.stdout)  # 42
```

Leaving the `with` block deletes the sandbox, even after an error. Without one, a
sandbox lasts until its `expires_at`, which you set with `ttl`.

**What do you want to do?**

- [Run code](#run-code-and-get-its-output)
- [Files](#work-with-files)
- [Servers, long builds, terminals, logs](#run-a-server-or-a-long-build)
- [Prepared state: fork, snapshot, template](#start-from-prepared-state)
- [Files that outlive a sandbox](#keep-files-between-sandboxes)
- [AWS and Google Cloud](#require-cloud-access-at-startup)
- [Secrets](#use-a-secret-the-sandbox-never-sees)
- [Build a template from a repository or setup commands](#build-a-template-from-code)
- [Come back later](#come-back-later) · [Stop paying](#stop-paying-while-idle)
- [Limits, time, network](#set-limits)
- [Many at once, with `asyncio`](#run-many-at-once)
- [Errors](#handle-errors) · [Cancel](#cancel)
- [Any other API call](#call-any-other-api-operation)
- [Types](#types) · [What it costs](#what-it-costs) · [Where it runs](#where-it-runs)

## Run code and get its output

```python
import sys

from beyond_sdk import Sandbox, Stdout

with Sandbox.create() as sandbox:
    # A program and its arguments. No shell parses them, so untrusted text is safe.
    result = sandbox.exec(["echo", "$HOME; echo no"])
    print(result.exit_code, result.stdout, result.stderr)

    # A shell line (`sh -c`). Never build it from untrusted text.
    sandbox.shell("echo hello | wc -c")

    # Code you were handed: write it, then run it.
    sandbox.files.write("/tmp/main.py", "print(sum(range(10)))")
    sandbox.exec(
        ["python3", "/tmp/main.py"],
        cwd="/tmp",
        env={"MODE": "test"},  # this command only. Not for secrets.
        timeout=30,  # seconds. No limit unless set.
        check=True,  # raise CommandFailedError on a non-zero exit
    )

    # Output as it arrives. Leaving the block kills the command.
    with sandbox.stream(["sh", "-c", "echo one; echo two"]) as frames:
        for frame in frames:
            if isinstance(frame, Stdout):
                sys.stdout.buffer.write(frame.data)
```

- A non-zero `exit_code` is a result, not an error, unless you pass `check=True`,
  as with `subprocess.run`. 127 is a missing command or `cwd`; signal N gives
  128+N.
- `timeout` kills the command and raises `CommandTimeoutError`.
- A command is sent once. If the reply is lost, `OutcomeUnknownError` is raised:
  check for side effects before running it again.
- `exec` raises `OutputTooLargeError` when there is more output than it can
  return. Use a job for that.
- Processes the command leaves in the background are killed and listed in
  `result.killed`. To keep one running, start a job.

## Work with files

```python
import tempfile
from pathlib import Path

from beyond_sdk import Sandbox

with Sandbox.create() as sandbox:
    files = sandbox.files

    files.write("/workspace/app/config.json", '{"port": 3000}')  # makes folders
    text = files.read("/workspace/app/config.json")  # str
    data = files.read_bytes("/workspace/app/config.json")  # bytes
    stat = files.stat("/workspace/app/config.json")  # None if missing
    listing = files.list("/workspace", depth=2)
    found = files.search("port", path="/workspace", literal=True)  # not a regex
    print(text, len(data), stat and stat.size, len(listing), found.matches[0].path)

    # Between your machine and the sandbox. Both take a file or a folder.
    local = Path(tempfile.mkdtemp(prefix="site-"))
    (local / "index.html").write_text("<h1>Hi</h1>\n")
    sandbox.upload(local, "/workspace/site")  # the folder's contents
    sandbox.download("/workspace/site", local / "copy")
    sandbox.download("/workspace/site/index.html", local / "one.html")

    files.delete("/workspace/site", recursive=True)
```

A download moves nothing into place until all of it has arrived. A new folder,
or a single file, then appears whole. Into a folder that exists, files move in
one at a time, so a disk failure at that point can leave only some of them. A
downloaded folder holds whatever the sandbox put there, so give untrusted output
a folder of its own. A link that leads out of that folder is left out, and
`skipped_links` in the result lists it. A virtual environment has such links:
make it again on your side.

`read` and `read_bytes` hold up to 64 MiB, then raise `OutputTooLargeError`; pass
`max_bytes` to change that. To avoid overwriting someone else's change, say which
version you read:

```python
from beyond_sdk import PreconditionFailedError, Sandbox

with Sandbox.create() as sandbox:
    first = sandbox.files.write("/workspace/plan.md", "v1")
    sandbox.files.write("/workspace/plan.md", "v2", if_unchanged=first.etag)
    try:
        sandbox.files.write("/workspace/plan.md", "v3", if_unchanged=first.etag)
    except PreconditionFailedError:
        print("changed since you read it: read it again")
```

`create_only=True` writes only if there is no file yet.

A relative path starts at `/root`, as commands do. `read` of a missing file
raises `NotFoundError`. `search` skips what `.gitignore` names; `list` does not.

If the server running a sandbox fails, its recent writes can be lost, and a small one can stay at risk for hours, even after `fsync`. Download what you must keep, or take a snapshot.

## Run a server or a long build

A job keeps running when `exec` would have ended and when your program exits.

```python
import sys
from urllib.request import Request, urlopen

from beyond_sdk import Sandbox

with Sandbox.create(http_ports=[3000], ttl=3600) as sandbox:
    # A build you wait for.
    build = sandbox.jobs.start(["sh", "-c", "echo compiling; sleep 2"])
    for chunk in build.output(text=True):
        sys.stdout.write(chunk.data)
    build.wait(check=True)  # raises CommandFailedError with the output's end

    # A server you leave running. -u: print the line we wait for at once.
    server = sandbox.jobs.start(["python3", "-u", "-m", "http.server", "3000"])
    server.wait_for_output("Serving HTTP", timeout=30)  # raises if it exits first

    # A link for a browser. Anyone who has it gets in until `expires_at`.
    link = sandbox.preview_url(port=3000)
    print(link.url, link.expires_at)

    # From code: the port's address, plus the traffic token.
    url, token = sandbox.url(3000), sandbox.traffic_access_token()
    if url is None:
        raise SystemExit("port 3000 is not published")
    headers: dict[str, str] = {}  # a public sandbox has no token and needs none
    if token is not None:
        headers["Beyond-Traffic-Access-Token"] = token.reveal()
    with urlopen(Request(url, headers=headers)) as response:
        print(response.status)

    # Its log so far. `logs()` reads every job's, and follows with `follow=True`.
    with sandbox.logs(job=server.id) as logs:
        for entry in logs:
            if entry.type == "line":
                print(entry.line)

    server.kill()  # stops it and what it started
    info = server.info()  # how it ended, and when
    print(info.state, info.end, info.ended_at)
```

Ports are private unless you create with `public_traffic=True`. A running
job keeps the sandbox awake, and billed. A server can sleep while nobody uses it,
and the next request to its port wakes it. The sandbox keeps the newest
part of a job's output. Some time after the job ends it drops the output, and
later the job. `collect()` waits for the end and returns the output; more than
its `max_bytes` raises `OutputTooLargeError`.

A terminal is a job with a `pty`:

```python
import sys

from beyond_sdk import PtySize, Sandbox

with Sandbox.create() as sandbox:
    term = sandbox.jobs.start(["bash"], pty=PtySize(cols=80, rows=24))
    term.stdin.write(b"echo hi; exit\n")
    for chunk in term.output():
        sys.stdout.buffer.write(chunk.data)
```

What it prints is raw, as a screen needs it: colors and other escape codes, and
`\r`. To wait for something in it, look for plain text and don't match from the
start of a line.

Job output is also logged, and JSON lines can be queried. `exec` output is not
logged.

```python
from beyond_sdk import Sandbox

with Sandbox.create() as sandbox:
    sandbox.jobs.start(["echo", '{"level":"error","message":"card declined"}']).wait()
    with sandbox.logs(query="level:error", since="15m") as logs:
        for entry in logs:
            if entry.type == "line":
                print(entry.line)
```

## Start from prepared state

```python
import time

from beyond_sdk import Sandbox

name = f"demo-{int(time.time())}"

with Sandbox.create() as base:
    base.files.write("/workspace/state", "ready")

    # Fork: copies of a live sandbox, running programs included.
    with base.fork(count=2) as copies:
        for copy in copies:
            print(copy.files.read("/workspace/state"))

    # Snapshot: a saved copy to start from later.
    saved = base.snapshot()
    with Sandbox.create(snapshot_id=saved.id) as again:
        print(again.files.read("/workspace/state"))

    # Template: a snapshot with a name.
    base.snapshot(template=name, tags=["prod"])
    with Sandbox.create(template=f"{name}:prod") as copy:
        print(copy.files.read("/workspace/state"))
```

- Delete a snapshot with `Snapshot.delete_by_id(id)`, a template with
  `Template.delete_by_id(id)`. Both raise `SnapshotInUseError` while a sandbox
  made from them exists. Deleting that sandbox and then them works: they wait up
  to 60 seconds for its delete to finish.
- `fork` and `snapshot` keep memory by default; `mode="filesystem"` keeps files
  only. A memory fork pauses the source for a few seconds and drops its open
  connections.
- A sandbox started from a snapshot has none of the source's `env_vars` or
  connections. Forks keep the variables.
- `snapshot(startup={"command": ..., "ready_command": ...})` starts your program
  and captures once `ready_command` exits 0.

## Keep files between sandboxes

A volume is a folder that outlives its sandbox. Mount it by name, and it is made
if there is none. A server failure can lose recent writes to it too.

```python
import time

from beyond_sdk import Sandbox, Volume, VolumeMount

name = f"demo-{int(time.time())}"  # yours would be fixed, like "workspace"
volumes: list[VolumeMount] = [{"name": name, "path": "/workspace"}]

with Sandbox.create(volumes=volumes) as first:
    first.files.write("/workspace/notes", "remember me")
# the sandbox is deleted here; the volume stays

# Accepted at once: it starts when the first has let go.
with Sandbox.create(volumes=volumes) as second:
    print(second.files.read("/workspace/notes"))  # remember me

# Storage is billed until you delete it.
for volume in Volume.list():
    print(volume.name, volume.size_bytes, volume.in_use)
```

- One sandbox at a time has a volume. A second one raises `VolumeInUseError`,
  whose `sandbox_id` says which has it.
- Deleting a sandbox keeps its named volumes.
- A fork, and a sandbox started from a snapshot, get their own copies at the same
  paths. A copy has no name and is deleted with its sandbox, unless you name it
  with `Volume.get(id).update(name=...)`.
- `Volume.delete_by_id(id)` just after the sandbox's `delete()` waits, up to 60
  seconds, for that delete to finish.
- Mount `{"volume_id": ..., "path": ...}` for a volume that must exist already.

## Require cloud access at startup

In **Settings → Connections → Cloud access**, choose AWS or Google Cloud.
You can set this up for the workspace before creating a Beyond project.

1. Enter the AWS role ARN or Google Cloud provider resource name. To use a
   name, enter `staging` in **Connection name**. Choose **Save and show trust settings**.
2. Choose **Copy instructions**. Send them to your agent or cloud admin along
   with the resources and actions the sandbox needs. Saving the connection
   alone grants no cloud permissions.
3. Choose **Test access**, then **Start billable test**. A temporary sandbox
   checks the AWS role identity or reads Google Cloud project details. Check
   **Cleanup** to confirm deletion. Test your workload's permissions separately.

Use the name with `Sandbox.create(connections=["staging"])`. To pin the same
target across new requests, open **Manual setup and details**, copy the
**Connection ID** and pass it in `connection_ids`. A deleted name can be assigned
to a different connection. Use one selector per request, with at most one
connection per provider. Pass `app_id` to target a specific Beyond project.

```python
import os

from beyond_sdk import Sandbox

with Sandbox.create(connection_ids=[os.environ["AWS_CONNECTION_ID"]]) as sandbox:
    print(sandbox.id)
```

Creation waits for startup and installation of all required connections
under one deadline. The compute node supplies short-lived credentials.
Your cloud provider decides which requests are allowed. Check `connection_id` on a
refusal or installation timeout. With your own idempotency key, an earlier
sandbox can still exist after a failed wait. A later `link` is asynchronous.
Use `repo` for private checkout. Forks need their own cloud connections.

## Use a secret the sandbox never sees

The SDK encrypts the value on your machine. The program sees a placeholder.
The compute node puts the value into HTTPS request headers only for hosts in
`allowed_hosts`. Plain HTTP and gRPC to those hosts are blocked.

New workspaces have a default project, so you can create a secret group
before your first sandbox. This example uses the sandbox's project ID so it
also works in older workspaces. Use a disposable workspace and test keys.
The example replaces the entire `sdk-example` group.

```python
"""Use a key without exposing it. Needs STRIPE_KEY, NEW_STRIPE_KEY and OPENAI_KEY."""

import os

from beyond_sdk import Beyond, Sandbox

stripe_key = os.environ["STRIPE_KEY"]
new_key = os.environ["NEW_STRIPE_KEY"]
openai_key = os.environ["OPENAI_KEY"]

beyond = Beyond()

with Sandbox.create(
    env_vars={
        "STRIPE_KEY": {"value": stripe_key, "allowed_hosts": ["api.stripe.com"]},  # a secret
        "NODE_ENV": {"value": "test", "secret": False},  # a setting
    }
) as sandbox:
    # Share a secret in the sandbox's project.
    # Use a dedicated group. replace writes its entire contents.
    beyond.env_groups.replace(
        "sdk-example",
        {"OPENAI_KEY": {"value": openai_key, "allowed_hosts": ["api.openai.com"]}},
        app_id=sandbox.state.app_id,
    )
    sandbox.env.set("OPENAI_KEY", {"from": "groups.sdk-example.OPENAI_KEY"})

    # The program sees a placeholder. Stripe sees the key.
    sandbox.shell(
        'curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"',
        check=True,
    )

    # Rotate it: a running program's next request uses the new value.
    sandbox.env.set("STRIPE_KEY", {"value": new_key, "allowed_hosts": ["api.stripe.com"]})
```

The placeholder has the secret's length and shape, so the two look alike. If a
host's answer repeats the secret, the program sees the placeholder there too. A
compressed answer cannot be checked, so it is refused: status 502,
`encoded_response`, after the request was sent. To check that the real value was sent, look for a `used` event in
`Beyond().env_events.list(sandbox_id=...)`. `curl -u "user:$KEY"` works too: the
value is found inside Basic authentication.

The group stays until `env_groups.delete("sdk-example")`, which raises `ConflictError`
while a sandbox uses it, and for a few seconds after that sandbox's delete.

A program that computes with a key, such as request signing, needs
`"secret": False`. A new name or a changed setting applies after `restart()`; the
returned `applies_at_restart` lists them. Values can't be read back. In CI or a
read-only container, set `BEYOND_NODE_KEY` and pass `tenant_id` to `Beyond`.

## Build a template from code

A build runs a repository, setup commands or both in a builder sandbox (billed
while it runs) and saves the files as a numbered build of a template.

```python
import time

from beyond_sdk import Sandbox, Template


def show(text: str) -> None:
    print(text, end="")


built = Template.build(
    f"tools-{int(time.time())}", setup="echo built > /etc/marker", on_output=show
)
if built.snapshot_id is not None:
    with Sandbox.create(snapshot_id=built.snapshot_id) as sandbox:
        print(sandbox.files.read("/etc/marker"))
```

In **Settings → Connections → Code hosts**, connect GitHub, Cursor Origin or
code.storage. For GitHub, grant the app repository access after signing in.

If one authorized connection can read the repository, pass just the URL and
an optional ref. If several match, `repo_connection_ambiguous` lists the
choices. Pass the ID you want in `repo.connection_id`.

```python
from beyond_sdk import Sandbox, Template

url = "https://github.com/acme/app"

Template.build("app", repo={"url": url, "ref": "main"}, setup="npm ci")

# Or clone into one sandbox, at /workspace/app, before `create` returns.
with Sandbox.create(repo={"url": url, "ref": "main"}) as sandbox:
    print(sandbox.files.list("/workspace/app"))
```

A failed build raises `BuildFailedError` with `exit_code` and `output_tail`.
`Template.build` waits at most `wait_timeout` (10 minutes); running out leaves
the build running. Put no secret in `setup`: it is stored.

If the builder's output can't be read to its end, the build goes on and you get
a `BeyondOutputWarning`, a `UserWarning`.

`template.update(auto_rebuild=True)` builds each new commit of the newest build's
branch, billed like any other build. Whoever can push to that branch changes what
new sandboxes start from.

## Come back later

```python
import sys

from beyond_sdk import Sandbox

first = Sandbox.create(labels={"task": "import"}, ttl=3600)
first.jobs.start(["sh", "-c", "sleep 5; echo done"], id="import")

# In another process: the ID is enough.
sandbox = Sandbox.connect(first.id)
job = sandbox.jobs.get("import")
done = job.collect(text=True)  # waits
print(done.end, done.stdout)

# Reading as it goes? Save `job.cursor`, and go on from there after a crash.
resumed = sandbox.jobs.resume(job.cursor)
for chunk in resumed.output():
    sys.stdout.buffer.write(chunk.data)

# Lost the ID: find it by label.
for found in Sandbox.list(labels={"task": "import"}):
    print(found.id, found.state.status, found.expires_at)

sandbox.delete()
```

`connect` and `list` never wake, resume or delete a sandbox, and what they return
can't be used in a `with` block.

## Stop paying while idle

```python
import math
from datetime import timedelta

from beyond_sdk import Sandbox

with Sandbox.create(
    ttl=math.inf,  # the deadline counts paused time, so have none
    idle_ttl=timedelta(days=7),  # delete after a week unused
) as sandbox:
    sandbox.pause()  # no compute billed; only resume() brings it back
    sandbox.resume()  # memory and disk return
```

A paused sandbox still bills for what it stores. Left alone, a sandbox also
sleeps by itself and the next command wakes it. If memory could not be saved,
`resume` starts from the files and running programs are gone.

## Set limits

```python
from beyond_sdk import Beyond, Sandbox

with Sandbox.create(
    vcpus=2,  # a cap, billed on use
    memory_mb=2048,  # a cap too: it starts smaller and grows. Disk can't be set.
    ttl=900,
    outbound={"mode": "allow_list", "allow": ["1.1.1.1/32"]},  # IPs, not names
) as sandbox:
    result = sandbox.exec(["curl", "-s", "--max-time", "5", "https://8.8.8.8"])
    print(result.exit_code)  # not 0: blocked

    sandbox.update(outbound={"mode": "deny_all"})

for limit in Beyond().limits.list():  # your plan's limits and use
    print(limit)
```

To allow a site by name, look up its addresses and allow each as `/32`. They can
change, and an allow list blocks DNS, so the sandbox needs the address too:
`curl --resolve example.com:443:<address> https://example.com`.

| Argument             | Left out           | Effect                                          |
| -------------------- | ------------------ | ----------------------------------------------- |
| `ttl`                | the plan's         | deletes the sandbox, even if busy               |
| `idle_ttl`           | off                | deletes the sandbox after this long idle        |
| `timeout`            | none               | kills the command: `CommandTimeoutError`        |
| `wait_timeout`       | 10 minutes         | stops waiting: `WaitTimeoutError`, work goes on |
| `outbound`           | everything allowed | `"deny_all"` and `"allow_list"` block DNS too   |
| `public_traffic`     | `False`            | `True`: anyone reaches the ports                |
| `private_networking` | `False`            | `True`: reach the project's other sandboxes     |

A time is a number of seconds or a `timedelta`, and `math.inf` is no limit.
An allow list blocks DNS too. To look names up, also allow the public server in
the sandbox's `/etc/resolv.conf`; each lookup first waits a few seconds for the
blocked one listed before it. A blocked HTTP request is answered with status
502, so `curl` needs `--fail` to notice; a blocked HTTPS one fails to connect.
Secrets reach their `allowed_hosts` whatever `outbound` says.

## Limits

At one of your limits a call raises `PlanLimitError`, with `limit`, `max` and
`used`, and `pay_cents` with `next_max` when paying would raise it. To ask for
more, hand `limit` straight to Beyond's staff, who answer by email:

```python
from beyond_sdk import Beyond, PlanLimitError

beyond = Beyond()
try:
    with beyond.sandboxes.create() as sandbox:
        sandbox.exec(["true"])
except PlanLimitError as error:
    if error.limit is None:
        raise
    beyond.support_requests.create("We launch next week.", limit=error.limit)
```

Spending money takes the `billing.spend` permission. It is opt-in (`opt_in` in
`GET /v1/permissions`): choosing every permission does not include it, neither
does the `admin` role, and only the workspace's owner can give it to a key.

## Run many at once

Every class has an async twin with the same calls: `AsyncSandbox`, `AsyncBeyond`,
and so on.

```python
import asyncio

from beyond_sdk import AsyncSandbox


async def attempt(number: int) -> str:
    async with AsyncSandbox.create() as sandbox:
        result = await sandbox.exec(["echo", f"attempt {number}"])
        return result.stdout


async def main() -> None:
    print(await asyncio.gather(*(attempt(number) for number in range(3))))


asyncio.run(main())
```

The sync classes work from many threads at once. Async means `asyncio`: `trio` is
not supported.

## Handle errors

Each kind of failure is a class, and all of them are `BeyondError`, with `code`,
`hint` (what to do), `retryable` and, when the API answered, `request_id` (quote it
to support). An uncaught one prints its hint.

```python
from beyond_sdk import CommandFailedError, Sandbox

with Sandbox.create() as sandbox:
    try:
        sandbox.exec(["sh", "-c", "echo no such table >&2; exit 1"], check=True)
    except CommandFailedError as error:
        print(error.exit_code, error.output_tail)
```

| Error                 | Meaning                                                  |
| --------------------- | -------------------------------------------------------- |
| `CommandFailedError`  | non-zero exit with `check=True`                          |
| `CommandTimeoutError` | `timeout` passed                                         |
| `PausedError`         | call `resume()` first                                    |
| `NotFoundError`       | no such thing: wrong ID or workspace, deleted or expired |
| `PlanLimitError`      | over your plan; see [Limits](#limits)                    |
| `CardRequiredError`   | the workspace has no card, so nothing new starts         |
| `WaitTimeoutError`    | still in progress; `sandbox_ids`, `snapshot_id` say what |
| `OutcomeUnknownError` | it may or may not have happened: check before repeating  |

When a create, fork, snapshot or restart gets no answer, the error carries
`idempotency_key`. Repeat the call on the same client with that key to get what
was made instead of a second one.

A command, a job call or a file change whose answer is lost raises
`OutcomeUnknownError`. When `retryable` is `True`, as for a plain `files.write` or
`files.delete`, just call it again: the result is the same.

## Cancel

Ctrl-C stops a sync call. In async code, cancel the task or use
`asyncio.timeout`. In `create` and `fork`, that first deletes what the call made,
within 10 seconds. Elsewhere it stops the wait, not work the server accepted: a
cancelled command may have run. `wait_timeout` deletes nothing.

## Call any other API operation

```python
from beyond_sdk import Beyond

# Your projects: the API calls them apps.
for app in Beyond().api.apps.list().data:
    print(app.id, app.name)
```

A list comes in pages: while `has_more`, pass `next_page` as `after`. Typed from
the API's specification, and raises the same errors. It does not
encrypt: set variables with `env_vars` and `env`.

## Configure the client

```python
import os

from beyond_sdk import Beyond

with Beyond(
    api_key=os.environ["BEYOND_API_KEY"],  # the default
    max_retries=2,  # of requests safe to repeat. Commands are never retried.
    request_timeout=60,  # one API request
) as beyond:
    print(beyond.sandboxes.list().page(limit=1))
```

`Sandbox`, `Snapshot`, `Volume`, `Template` and `Build` use a default client read
from `BEYOND_API_KEY`, `BEYOND_BASE_URL` and `BEYOND_NODE_KEY`. Pass `tenant_id`
if your key can use more than one workspace.

## Types

The package ships its types and passes pyright and mypy in strict mode, with no
`Any` in a public signature. A wrong option name, `with` on a sandbox you did not
create, `resize` on a job without a terminal: your checker finds these before you
run anything.

## What it costs

A sandbox bills for what it uses while it runs. A paused one bills only for what
it stores. Snapshots, templates and volumes bill for storage until you delete
them.

## Where it runs

Python 3.11 or newer, on Linux and macOS. Keep your API key on a server: anyone
who has it can do what it can.
