# @beyond.dev/sdk

**Give every idea, and every agent, its own sandbox.**

A sandbox is a Linux machine your code starts, uses and throws away. Run code in
it, fork it while it's running, save it, and start the next one from there.

```sh
npm install @beyond.dev/sdk
export BEYOND_API_KEY=… # beyond.dev, under Settings → API keys
```

```ts
// main.mts, then: node main.mts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();

const { stdout } = await sandbox.exec("python3", ["-c", "print(6 * 7)"]);
console.log(stdout); // 42
```

`await using` deletes the sandbox when your code is done with it, even after an
error. Without it, a sandbox lasts until its `expiresAt`, which you set with
`ttlSeconds`.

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
- [Give a model a sandbox](#give-a-model-a-sandbox)
- [Errors](#handle-errors) · [Cancel](#cancel)
- [Any other API call](#call-any-other-api-operation)
- [What it costs](#what-it-costs) · [Where it runs](#where-it-runs)

## Run code and get its output

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();

// A program and its arguments. No shell parses them, so untrusted text is safe.
const result = await sandbox.exec("echo", ["$HOME; echo no"]);
console.log(result.exitCode, result.stdout, result.stderr);

// A shell line (`sh -c`). Never build it from untrusted text.
await sandbox.shell("echo hello | wc -c");

// Code you were handed: write it, then run it.
await sandbox.files.write("/tmp/main.py", "print(sum(range(10)))");
await sandbox.exec("python3", ["/tmp/main.py"], {
  cwd: "/tmp",
  env: { MODE: "test" }, // this command only. Not for secrets.
  timeoutMs: 30_000, // no limit unless set
  check: true, // throw `command_failed` on a non-zero exit
});

// Output as it arrives. Leaving the loop kills the command.
for await (const frame of sandbox.stream("sh", ["-c", "echo one; echo two"])) {
  if (frame.type === "stdout") process.stdout.write(frame.data);
}
```

- A non-zero `exitCode` is a result, not an error, unless you pass `check: true`.
  127 is a missing command or `cwd`; signal N gives 128+N.
- `timeoutMs` kills the command and throws `command_timeout`, which has the
  `stdout` and `stderr` so far, and no exit code.
- A command is sent once. If the reply is lost, `outcome_unknown` is thrown:
  check for side effects before running it again.
- `exec` throws `output_too_large` when there is more output than it can return.
  Use a job for that.
- Processes the command leaves in the background are killed and listed in
  `result.killed`. To keep one running, start a job.

## Work with files

```ts
import { Sandbox } from "@beyond.dev/sdk";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

await using sandbox = await Sandbox.create();
const { files } = sandbox;

await files.write("/workspace/app/config.json", `{"port":3000}`); // makes folders
const text = await files.read("/workspace/app/config.json"); // string
const bytes = await files.readBytes("/workspace/app/config.json"); // Uint8Array
const stat = await files.stat("/workspace/app/config.json"); // null if missing
const { entries } = await files.list("/workspace", { depth: 2 });
const { matches } = await files.search("port", {
  path: "/workspace",
  literal: true, // plain text, not a regular expression
});
console.log(text, bytes.length, stat?.size, entries.length, matches[0]?.path);

// Between your machine and the sandbox. Both take a file or a folder.
const local = await mkdtemp(join(tmpdir(), "site-"));
await writeFile(join(local, "index.html"), "<h1>Hi</h1>\n");
await sandbox.upload(local, "/workspace/site"); // the folder's contents
await sandbox.download("/workspace/site", join(local, "copy"));
await sandbox.download("/workspace/site/index.html", join(local, "one.html"));

await files.delete("/workspace/site", { recursive: true });
```

A download moves nothing into place until all of it has arrived. A new folder,
or a single file, then appears whole. Into a folder that exists, files move in
one at a time, so a disk failure at that point can leave only some of them. A
downloaded folder holds whatever the sandbox put there, so give untrusted output
a folder of its own. A link that leads out of that folder is left out, and
`skippedLinks` in the result lists it. A Python virtual environment has such
links: make it again on your side.

`read` and `readBytes` hold up to 64 MiB, then throw `output_too_large`; pass
`maxBytes` to change that. For a file too big for memory, stream it. To avoid
overwriting someone else's change, say which version you read:

```ts
import { isBeyondError, Sandbox } from "@beyond.dev/sdk";
import { openAsBlob } from "node:fs";

await using sandbox = await Sandbox.create();
const { files } = sandbox;

const big = await openAsBlob(process.execPath);
await files.write("/workspace/big", big.stream());
let size = 0;
for await (const chunk of await files.readStream("/workspace/big")) {
  size += chunk.length;
}
console.log(size === big.size); // true

const { etag } = await files.write("/workspace/plan.md", "v1");
await files.write("/workspace/plan.md", "v2", { ifUnchanged: etag });
try {
  await files.write("/workspace/plan.md", "v3", { ifUnchanged: etag });
} catch (error) {
  if (!isBeyondError(error, "precondition_failed")) throw error;
  console.log("changed since you read it: read it again");
}
```

`createOnly: true` writes only if there is no file yet.

A relative path starts at `/root`, as commands do. `read` of a missing file
throws `not_found`. `search` skips what `.gitignore` names; `list` does not.
Both set `truncated` when the answer was cut.

If the server running a sandbox fails, its recent writes can be lost, and a small one can stay at risk for hours, even after `fsync`. Download what you must keep, or take a snapshot.

## Run a server or a long build

A job keeps running when `exec` would have ended and when your program exits.

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  httpPorts: [3000],
  ttlSeconds: 3600,
});

// A build you wait for.
const build = await sandbox.jobs.start("sh", ["-c", "echo compiling; sleep 2"]);
for await (const chunk of build.output({ encoding: "utf8" })) {
  process.stdout.write(chunk.data);
}
await build.wait({ check: true }); // throws `command_failed` with the output's end

// A server you leave running. -u: print the line we wait for at once.
const server = await sandbox.jobs.start("python3", [
  "-u",
  "-m",
  "http.server",
  "3000",
]);
// Throws `ended_before_output` if it exits first.
await server.waitForOutput("Serving HTTP", { timeoutMs: 30_000 });

// A link for a browser, not for `fetch`. Anyone who has it gets in until `expiresAt`.
const { url, expiresAt } = await sandbox.previewUrl({ port: 3000 });
console.log(url, expiresAt);

// From code: the port's address, plus the traffic token.
const response = await fetch(sandbox.url(3000)!, {
  headers: {
    "Beyond-Traffic-Access-Token": sandbox.trafficAccessToken!.reveal(),
  },
});
console.log(response.status);

// Its log so far. `logs()` reads every job's, and follows with `follow: true`.
for await (const entry of sandbox.logs({ job: server.id })) {
  if (entry.type === "line") console.log(entry.line);
}

await server.kill(); // stops it and what it started
const { state, end, endedAt } = await server.info(); // how it ended, and when
console.log(state, end, endedAt);
```

Ports are private unless you create with `publicTraffic: true`. A running
job keeps the sandbox awake, and billed. A server can sleep while nobody uses it,
and the next request to its port wakes it. A job keeps the
newest of its output, for a while after it ends. `info()` says when it ended,
which `exec` does not. `collect()` waits for the end and returns the output; more
than its `maxBytes` throws `output_too_large`.

A terminal is a job with a `pty`:

```ts
const term = await sandbox.jobs.start("bash", [], {
  pty: { cols: 80, rows: 24 },
});
await term.stdin.write("echo hi; exit\n");
for await (const chunk of term.output()) process.stdout.write(chunk.data);
```

What it prints is raw, as a screen needs it: colors and other escape codes, and
`\r`. To wait for something in it, look for plain text and don't match from the
start of a line.

Job output is also logged, and JSON lines can be queried. `exec` output is not
logged.

```ts
const job = await sandbox.jobs.start("echo", [
  `{"level":"error","message":"card declined"}`,
]);
await job.wait();
for await (
  const entry of sandbox.logs({ query: "level:error", since: "15m" })
) {
  if (entry.type === "line") console.log(entry.line);
}
```

## Start from prepared state

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using base = await Sandbox.create();
await base.files.write("/workspace/state", "ready");

// Fork: copies of a live sandbox, running programs included.
{
  await using copies = await base.fork({ count: 1 });
  for (const copy of copies) {
    console.log(await copy.files.read("/workspace/state"));
  }
}

// Snapshot: a saved copy to start from later.
const saved = await base.snapshot();
{
  await using again = await Sandbox.create({ snapshotId: saved.id });
  console.log(await again.files.read("/workspace/state"));
}

// Template: a snapshot with a name.
const name = `demo-${Date.now()}`;
const named = await base.snapshot({ template: name, tags: ["prod"] });
{
  await using copy = await Sandbox.create({ template: `${name}:prod` });
  console.log(await copy.files.read("/workspace/state"));
}

console.log(saved.id, named.templateId);
```

- Delete a snapshot with `(await Snapshot.get(id)).delete()`, a template with
  `Template.delete(templateId)`. Both throw `snapshot_in_use` while a sandbox
  made from them exists. Deleting that sandbox and then them works: they wait up
  to 60 seconds for its delete to finish.
- `fork` and `snapshot` keep memory by default; `mode: "filesystem"` keeps files
  only. A memory fork pauses the source for a few seconds and drops its open
  connections.
- A sandbox started from a snapshot has none of the source's `envVars` or
  connections. Forks keep the variables.
- `base.snapshot({ startup: { command, readyCommand } })` starts your program and
  captures once `readyCommand` exits 0.

## Keep files between sandboxes

A volume is a folder that outlives its sandbox. Mount it by name, and it is made
if there is none. A server failure can lose recent writes to it too.

```ts
import { Sandbox, Volume } from "@beyond.dev/sdk";

const name = `demo-${Date.now()}`; // yours would be fixed, like "workspace"
const volumes = [{ name, path: "/workspace" }];

{
  await using first = await Sandbox.create({ volumes });
  await first.files.write("/workspace/notes", "remember me");
} // the sandbox is deleted here; the volume stays

// Accepted at once: it starts when the first has let go.
await using second = await Sandbox.create({ volumes });
console.log(await second.files.read("/workspace/notes")); // remember me

// A fork gets its own copy, deleted with the fork unless you name it.
{
  await using copies = await second.fork();
  const copy = copies[0].state.volumes?.[0];
  if (copy !== undefined) {
    const kept = await Volume.get(copy.volumeId);
    await kept.update({ name: `${name}-kept` });
  }
}

// Storage is billed until you delete it.
for await (const volume of Volume.list()) {
  console.log(volume.name, volume.sizeBytes, volume.inUse);
}
```

- One sandbox at a time has a volume. A second one throws `volume_in_use`, whose
  `sandboxId` says which has it.
- Deleting a sandbox keeps its named volumes.
- A fork, and a sandbox started from a snapshot, get their own copies at the same
  paths. A copy has no name and is deleted with its sandbox, unless you name it.
- Storage bills until you delete the volume: `Volume.delete(id)`. Just after the
  sandbox's `delete()` it waits, up to 60 seconds, for that delete to finish.
- Mount `{ volumeId, path }` for a volume that must exist already.
- `Sandbox.create` takes several. With `snapshotId` or `template`, yours takes
  the place of the snapshot's at the same path, and the sandbox starts from the
  snapshot's files, not its memory.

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

Use the name with `Sandbox.create({ connections: ["staging"] })`. To pin the same
target across new requests, open **Manual setup and details**, copy the
**Connection ID** and pass it in `connectionIds`. A deleted name can be assigned
to a different connection. Use one selector per request, with at most one
connection per provider. Pass `appId` to target a specific Beyond project.

```ts
import { Sandbox } from "@beyond.dev/sdk";

const role = process.env["AWS_CONNECTION_ID"];
if (!role) throw new Error("Set AWS_CONNECTION_ID");
await using sandbox = await Sandbox.create({ connectionIds: [role] });
console.log(sandbox.id);
```

Creation waits for startup and installation of all required connections
under one deadline. The compute node supplies short-lived credentials.
Your cloud provider decides which requests are allowed. Check `connectionId` on a
refusal or installation timeout. With your own idempotency key, an earlier
sandbox can still exist after a failed wait. A later `link` is asynchronous.
Use `repo` for private checkout. Forks need their own cloud connections.

## Use a secret the sandbox never sees

The SDK encrypts the value on your machine. The program sees a placeholder.
The compute node puts the value into HTTPS request headers only for hosts in
`allowedHosts`. Plain HTTP and gRPC to those hosts are blocked.

New workspaces have a default project, so you can create a secret group
before your first sandbox. This example uses the sandbox's project ID so it
also works in older workspaces. Use a disposable workspace and test keys.
The example replaces the entire `sdk-example` group.

```ts
// Use a key without exposing it.
// Needs STRIPE_KEY, NEW_STRIPE_KEY and OPENAI_KEY.
import { beyond, Sandbox } from "@beyond.dev/sdk";

const {
  STRIPE_KEY: stripeKey = "",
  NEW_STRIPE_KEY: newKey = "",
  OPENAI_KEY: openaiKey = "",
} = process.env;
if (!stripeKey || !newKey || !openaiKey) {
  throw new Error("set the three variables above");
}
const stripe = { allowedHosts: ["api.stripe.com"] } as const;

await using sandbox = await Sandbox.create({
  envVars: {
    STRIPE_KEY: { value: stripeKey, ...stripe }, // a secret
    NODE_ENV: { value: "test", secret: false }, // a setting
  },
});

// Share a secret in the sandbox's project.
// Use a dedicated group. replace writes its entire contents.
await beyond.envGroups.replace(
  "sdk-example",
  { OPENAI_KEY: { value: openaiKey, allowedHosts: ["api.openai.com"] } },
  { appId: sandbox.state.appId },
);
await sandbox.env.set("OPENAI_KEY", { from: "groups.sdk-example.OPENAI_KEY" });

// The program sees a placeholder. Stripe sees the key.
const balance =
  `curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"`;
await sandbox.shell(balance, { check: true });

// Rotate it: a running program's next request uses the new value.
await sandbox.env.set("STRIPE_KEY", { value: newKey, ...stripe });
```

The placeholder has the secret's length and shape, so the two look alike. If a
host's answer repeats the secret, the program sees the placeholder there too. A
compressed answer cannot be checked, so it is refused: status 502,
`encoded_response`, after the request was sent. To check that the real value was sent, look for a `used` event in
`beyond.envEvents.list({ sandboxId })`. `curl -u "user:$KEY"` works too: the
value is found inside Basic authentication.

The group stays until `beyond.envGroups.delete("sdk-example")`, which throws `conflict`
while a sandbox uses it, and for a few seconds after that sandbox's delete.

A program that computes with a key, such as request signing, needs
`secret: false`. A new name or a changed setting applies after `restart()`; the
returned `appliesAtRestart` lists them. Values can't be read back. In CI or a
read-only container, set `BEYOND_NODE_KEY` and `tenantId`
([`ClientOptions.nodeKey`](https://github.com/beyondoss/sdk/blob/main/ts/src/client.ts)).

## Give a model a sandbox

```ts
import { Sandbox } from "@beyond.dev/sdk";
import { agentTools } from "@beyond.dev/sdk/tools";

await using sandbox = await Sandbox.create();
const tools = agentTools(sandbox);
// exec, read_file, write_file, edit_file, list_dir, search: each has a name,
// a description, a JSON schema and run(input).
console.log(await tools.exec.run({ command: "python3 --version" }));
```

A model's mistake comes back as `{ error }` for it to correct, output is bounded,
and `readOnly`, `folder` and `timeoutMs` limit what it can do. See the
[guide](https://github.com/beyondoss/sdk/blob/main/ts/GUIDE.md#give-a-model-a-sandbox),
which also covers MCP agents, and
[what is protected and what is not](https://github.com/beyondoss/sdk/blob/main/ts/SECURITY-LIMITS.md).

## Build a template from code

A build runs a repository, setup commands or both in a builder sandbox (billed
while it runs) and saves the files as a numbered build of a template.

```ts
import { Sandbox, Template } from "@beyond.dev/sdk";

const built = await Template.build(`tools-${Date.now()}`, {
  setup: "echo built > /etc/marker",
  onOutput: (text) => process.stdout.write(text),
});
await using sandbox = await Sandbox.create({ snapshotId: built.snapshotId });
console.log(await sandbox.files.read("/etc/marker"));

console.log(built.templateId);
```

In **Settings → Connections → Code hosts**, connect GitHub, Cursor Origin or
code.storage. For GitHub, grant the app repository access after signing in.

If one authorized connection can read the repository, pass just the URL and
an optional ref. If several match, `repo_connection_ambiguous` lists the
choices. Pass the ID you want in `repo.connectionId`.

```ts
import { Sandbox, Template } from "@beyond.dev/sdk";

const url = "https://github.com/acme/app";

await Template.build("app", { repo: { url, ref: "main" }, setup: "npm ci" });

// Or clone into one sandbox, at /workspace/app, before `create` returns.
await using sandbox = await Sandbox.create({ repo: { url, ref: "main" } });
```

A failed build throws `build_failed` with `exitCode` and `outputTail`. `Template.build`
waits at most `waitTimeoutMs` (10 minutes); running out, or aborting, leaves the
build running. Put no secret in `setup`: it is stored.

To build each new commit, turn on Auto-rebuild:

```ts
import { Template } from "@beyond.dev/sdk";

const [template] = (await Template.list({ search: "app" }).page()).items;
await template?.update({ autoRebuild: true });
```

It follows the branch of the newest build, checks it for new commits, and each build is
billed like any other. Whoever can push to that branch changes what new sandboxes
start from.

## Come back later

```ts
import { Sandbox } from "@beyond.dev/sdk";

const first = await Sandbox.create({
  labels: { task: "import" },
  ttlSeconds: 3600,
});
await first.jobs.start("sh", ["-c", "sleep 5; echo done"], { id: "import" });

// In another process: the ID is enough.
const sandbox = await Sandbox.connect(first.id);
const job = await sandbox.jobs.get("import");
const { stdout, end } = await job.collect({ encoding: "utf8" }); // waits
console.log(end.status, stdout);

// Reading as it goes? Save `job.cursor`, and go on from there after a crash.
const saved = job.cursor;
const resumed = await sandbox.jobs.resume(saved);
for await (const chunk of resumed.output()) process.stdout.write(chunk.data);

// Lost the ID: find it by label.
for await (const found of Sandbox.list({ labels: { task: "import" } })) {
  console.log(found.id, found.state.status, found.expiresAt);
}

await sandbox.delete();
```

`connect` and `list` never wake, resume or delete a sandbox, and their handles
don't work with `await using`.

## Stop paying while idle

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  ttlSeconds: null, // the deadline counts paused time, so have none
  idleTtlSeconds: 7 * 86_400, // delete after a week unused
});

await sandbox.pause(); // no compute billed; only `resume()` brings it back
await sandbox.resume(); // memory and disk return
```

A paused sandbox still bills for what it stores. Left alone, a sandbox also
sleeps by itself and the next command wakes it. If memory could not be saved,
`resume` starts from the files and running programs are gone.

## Set limits

```ts
import { beyond, Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  vcpus: 2, // a cap, billed on use
  memoryMb: 2048, // a cap too: it starts smaller and grows. Disk can't be set.
  ttlSeconds: 900,
  outbound: { mode: "allow_list", allow: ["1.1.1.1/32"] }, // IPs, not names
});

const { exitCode } = await sandbox.exec("curl", [
  "-s",
  "--max-time",
  "5",
  "https://8.8.8.8",
]);
console.log(exitCode); // not 0: blocked

await sandbox.update({ outbound: { mode: "deny_all" } });
console.log(await beyond.limits.list()); // your plan's limits and use
```

To allow a site by name, look up its addresses and allow each as `/32`. They can
change, and an allow list blocks DNS, so the sandbox needs the address too:
`curl --resolve example.com:443:<address> https://example.com`.

| Option              | Default       | Effect                                      |
| ------------------- | ------------- | ------------------------------------------- |
| `ttlSeconds`        | `expiresAt`   | deletes the sandbox, even if busy           |
| `idleTtlSeconds`    | off           | deletes the sandbox after this long idle    |
| `timeoutMs`         | none          | kills the command: `command_timeout`        |
| `waitTimeoutMs`     | 600,000       | stops waiting: `wait_timeout`, work goes on |
| `outbound.mode`     | `"allow_all"` | `"deny_all"` and a list block DNS too       |
| `publicTraffic`     | `false`       | `true`: anyone reaches the ports            |
| `privateNetworking` | `false`       | `true`: reach the project's other sandboxes |

An allow list blocks DNS too. To look names up, also allow the public server in
the sandbox's `/etc/resolv.conf`; each lookup first waits a few seconds for the
blocked one listed before it. A blocked HTTP request is answered with status
502, so `curl` needs `--fail` to notice; a blocked HTTPS one fails to connect.
Secrets reach their `allowedHosts` whatever `outbound` says.

## Limits

At one of your limits a call throws `plan_limit`, with `limit`, `max` and `used`,
and `payCents` with `nextMax` when paying would raise it. To ask for more, hand
`limit` straight to Beyond's staff, who answer by email:

```ts
import { beyond, isBeyondError, Sandbox } from "@beyond.dev/sdk";

try {
  await using sandbox = await Sandbox.create();
  await sandbox.exec("true");
} catch (error) {
  if (!isBeyondError(error, "plan_limit") || error.limit === undefined) {
    throw error;
  }
  await beyond.supportRequests.create("We launch next week.", {
    limit: error.limit,
  });
}
```

Spending money takes the `billing.spend` permission. It is opt-in (`opt_in` in
`GET /v1/permissions`): choosing every permission does not include it, neither
does the `admin` role, and only the workspace's owner can give it to a key.

## Handle errors

The SDK throws `BeyondError` with `code`, `hint` (what to do),
`retryable` and, when the API answered, `requestId` (quote it to support). The
exceptions: `sandbox.engine` throws its own errors, a stream you pass to
`files.write` throws its own, and aborting your `signal` throws its reason.

```ts
import { isBeyondError, Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();
try {
  await sandbox.exec("sh", ["-c", "echo no such table >&2; exit 1"], {
    check: true,
  });
} catch (error) {
  if (!isBeyondError(error, "command_failed")) throw error; // narrows the type
  console.log(error.exitCode, error.outputTail);
}
```

| `code`            | Meaning                                                  |
| ----------------- | -------------------------------------------------------- |
| `command_failed`  | non-zero exit with `check: true`                         |
| `command_timeout` | `timeoutMs` passed                                       |
| `paused`          | call `resume()` first                                    |
| `not_found`       | no such thing: wrong ID or workspace, deleted or expired |
| `plan_limit`      | over your plan; see [Limits](#limits)                    |
| `card_required`   | the workspace has no card, so nothing new starts         |
| `wait_timeout`    | still in progress; `sandboxIds`, `snapshotId` say what   |
| `outcome_unknown` | it may or may not have happened: check before repeating  |

When a create, fork, snapshot or restart gets no answer, the error carries
`idempotencyKey`. Repeat the call on the same client with that key to get what
was made instead of a second one.

A command, a job call or a file change whose answer is lost throws
`outcome_unknown`. When `retryable` is `true`, as for a plain `files.write` or
`files.delete`, just call it again: the result is the same. A lost `jobs.start`
carries `jobId`, so `sandbox.jobs.get(jobId)` says whether it runs.

## Cancel

Calls take a `signal`, and aborting throws its reason.

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  signal: AbortSignal.timeout(60_000),
});
```

In `create` and `fork`, an abort first deletes what the call made, within 10
seconds: await the call before your program exits. A failed cleanup emits a
`BeyondCleanupWarning` process warning. Elsewhere it stops the wait, not work the
server accepted. `waitTimeoutMs` deletes nothing.

## Call any other API operation

```ts
import { beyond } from "@beyond.dev/sdk";

// Your projects: the API calls them apps.
const page = await beyond.api.GET("/v1/apps"); // the response body itself
for (const app of page.data) console.log(app.id, app.name);
```

A list comes in pages: while `has_more`, pass `next_page` as `after`. Typed from the API's spec, with its `snake_case` names, and throws
`BeyondError`. It does not encrypt: set variables with `envVars` and `env`.

## Configure the client

```ts
import { Beyond } from "@beyond.dev/sdk";

const client = new Beyond({
  apiKey: process.env["BEYOND_API_KEY"], // the default
  maxRetries: 2, // of requests safe to repeat. Commands are never retried.
  requestTimeoutMs: 60_000, // one API request
});
await client.sandboxes.list().page({ limit: 1 });
```

`Sandbox`, `Snapshot`, `Volume`, `Template`, `Build` and `beyond` use a default client
read from `BEYOND_API_KEY`, `BEYOND_BASE_URL` and `BEYOND_NODE_KEY`. Pass
`tenantId` if your key can use more than one workspace.

## What it costs

A sandbox bills for what it uses while it runs. A paused one bills only for what
it stores. Snapshots, templates and volumes bill for storage until you delete
them.

## Where it runs

On a server, on these:

| Runtime             | What works                                                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node 22.14 or later | Everything. Tested on 22.14, 24 and 26.                                                                                                                                                                                                                             |
| Bun                 | Everything we tested, on 1.5: commands, files, jobs, logs, secrets and errors.                                                                                                                                                                                      |
| Cloudflare Workers  | With `nodejs_compat`: commands, streams, files, variables and lifecycle. Not `jobs.start`, `jobs.get`, terminals or `logs({ follow: true })`: they throw a `CompileError`, because Workers forbids the WebAssembly they load. `upload` and `download` are untested. |
| Vercel Edge         | Nothing: the package needs Node modules. Use the Node runtime.                                                                                                                                                                                                      |
| A web page          | Nothing, on purpose, since your API key would be public. The package needs Node's `Buffer`, so it does not load; with a polyfill, a client throws `forbidden`. No request is sent.                                                                                  |

`await using` needs Node 24, Bun, or a compiler. In plain JavaScript on Node 22,
write:

```js
import { Sandbox } from "@beyond.dev/sdk";

const sandbox = await Sandbox.create();
try {
  await sandbox.exec("python3", ["-c", "print(6 * 7)"]);
} finally {
  await sandbox.delete();
}
```

## More

[Examples](https://github.com/beyondoss/sdk/tree/main/ts/examples), one per job.
For an agent writing code: `GUIDE.md` and `llms.txt` are in the package.
