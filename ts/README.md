# @beyond.dev/sdk

The Beyond SDK for TypeScript: sandboxes you can create, fork, snapshot and
pause from your program. It needs Node 22.14 or later and does not run in a web
page.

```sh
npm install @beyond.dev/sdk
export BEYOND_API_KEY=…
```

Sandboxes are billed while they exist. One made with no `ttlSeconds` is deleted
after 20 minutes, and `await using` deletes it when your block ends.

## Create a sandbox

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  ttlSeconds: 900,
  labels: { run: "docs" },
});
console.log(sandbox.id, sandbox.name, sandbox.state.status);
console.log(sandbox.url()); // where port 8080 is served
```

## Fork a running one

Each child carries on where the source is, programs and all.

```ts
await using source = await Sandbox.create();
await using copies = await source.fork({ count: 2 });
for (const copy of copies) console.log(copy.id);
```

## Save and start again

```ts
await using base = await Sandbox.create();
const saved = await base.snapshot();
await using again = await Sandbox.create({ snapshotId: saved.id });
// Snapshots are kept, and billed, until you delete them.
```

## Stop paying while idle

```ts
await using sandbox = await Sandbox.create({ ttlSeconds: null });
await sandbox.pause(); // only resume() brings it back
await sandbox.resume();
```

## Keys and settings

Values are encrypted on your machine. A program in the sandbox sees a
placeholder for a secret; the real value is put into its HTTPS request headers
to the hosts you name.

```ts
await using sandbox = await Sandbox.create({
  envVars: {
    STRIPE_KEY: { value: stripeKey, allowedHosts: ["api.stripe.com"] },
    NODE_ENV: { value: "test", secret: false },
  },
});
await sandbox.env.set("NODE_ENV", { value: "production", secret: false });
```

## Find, list and clean up

```ts
import { beyond, Sandbox } from "@beyond.dev/sdk";

for await (const each of Sandbox.list({ labels: { run: "docs" } })) {
  await each.delete();
}
console.log(await beyond.limits.list());
const { data: apps } = await beyond.api.GET("/v1/apps"); // any operation
```

## Errors

Everything thrown is a `BeyondError` with a `code`, a `hint`, `retryable` and,
when the API answered, a `requestId` to quote to support.

```ts
import { isBeyondError } from "@beyond.dev/sdk";

try {
  await Sandbox.connect(id);
} catch (error) {
  if (!isBeyondError(error)) throw error;
  console.log(error.code, error.hint);
}
```

Aborting your own `signal` throws its reason. In `create` and `fork` it first
deletes what the call made, within 10 seconds, so await the call before your
program exits. If that fails, you get a process warning named
`BeyondCleanupWarning`. Running out of `waitTimeoutMs` deletes nothing.

```ts
const signal = AbortSignal.timeout(30_000);
await using sandbox = await Sandbox.create({ signal });
```

If the answer to a create, fork, snapshot or restart never comes, the error
carries `idempotencyKey`. Make the same call again on the same client with that
key and you get what was made, not a second one.

## Settings

`new Beyond({ apiKey, baseUrl, tenantId, … })`. `BEYOND_API_KEY`,
`BEYOND_BASE_URL` and `BEYOND_NODE_KEY` are read when the option is left out.

## Not built yet

These are part of the types and throw `not_implemented` today: running commands
(`exec`, `shell`, `stream`), files, upload and download, jobs and terminals,
logs, connections, templates, builds and repository branches.
