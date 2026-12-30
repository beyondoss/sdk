<a href="https://beyond.dev"><img src="assets/banner.svg" alt="Run anything, anywhere, all at once." width="100%"></a>

# Beyond SDK

**Give every idea, and every agent, its own sandbox.**

A sandbox is a Linux machine your code starts, uses and throws away. Run what an
agent wrote. Fork the machine while it's running and try three things at once.
Save it, and start the next one from there.

## Start here

Install it and set your API key. Yours is at [beyond.dev](https://beyond.dev),
under **Settings → API keys**.

```sh
export BEYOND_API_KEY=…
npm install @beyond.dev/sdk   # TypeScript and JavaScript
pip install beyond-sdk        # Python
```

**TypeScript**

```ts
// main.mts, then: node main.mts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();

const { stdout } = await sandbox.exec("python3", ["-c", "print(6 * 7)"]);
console.log(stdout); // 42
```

`await using` deletes the sandbox when your code is done with it. It needs Node 24;
here's [the same thing on Node 22](ts/README.md#node-versions).

**Python**

```python
from beyond_sdk import Sandbox

with Sandbox.create() as sandbox:
    result = sandbox.exec(["python3", "-c", "print(6 * 7)"])
    print(result.stdout)  # 42
```

Leaving the `with` block deletes the sandbox. It needs Python 3.11 or newer. Every class has
an [`asyncio` twin](py/README.md#run-many-at-once).

## What are you trying to do?

These are in TypeScript. Python does every one of them too: the
[Python guide](py/README.md) goes job by job.

### Run code you didn't write

Whatever it does, it does it over there. This one can't reach the network.

```ts
await using sandbox = await Sandbox.create({ outbound: { mode: "deny_all" } });

await sandbox.files.write("/tmp/main.py", codeFromYourAgent);
const run = await sandbox.exec("python3", ["/tmp/main.py"], {
  timeoutMs: 30_000,
});
console.log(run.exitCode, run.stdout, run.stderr);
```

### Try it more than one way

Fork a sandbox and each copy picks up mid-thought: same files, same memory, same
programs still running. Start a counter, fork it, and read all three.

```ts
await sandbox.jobs.start("sh", [
  "-c",
  "while :; do i=$((i+1)); echo $i > /tmp/count; sleep 1; done",
]);

await using copies = await sandbox.fork({ count: 2 });
for (const each of [sandbox, ...copies]) {
  console.log(await each.files.read("/tmp/count")); // none of them start over
}
```

Swap the counter for your app with its dependencies installed and its server up,
and give each agent a copy.

### Set up once, start from there

Do the slow part one time, name it, and every new sandbox begins after it.

```ts
await sandbox.shell("pip install pandas", { check: true });
await sandbox.snapshot({ template: "pandas" });

await using ready = await Sandbox.create({ template: "pandas" });
await ready.exec("python3", ["-c", "import pandas"], { check: true });
```

### Put it on a URL

```ts
const server = await sandbox.jobs.start("python3", [
  "-u",
  "-m",
  "http.server",
  "8080",
]);
await server.waitForOutput("Serving HTTP");

const { url } = await sandbox.previewUrl();
console.log(url); // open it, or send it to someone
```

### Give a sandbox cloud access

Connect an AWS role or Google Cloud workload identity in **Settings →
Connections**. Pass its workspace name or ID when you create the sandbox.
The [TypeScript guide](ts/README.md#require-cloud-access-at-startup) and
[Python guide](py/README.md#require-cloud-access-at-startup) show how to
set up trust and test access.

### Let it use a key it can't read

The program sees a placeholder. Stripe sees the key.

```ts
await using sandbox = await Sandbox.create({
  envVars: {
    STRIPE_KEY: { value: stripeKey, allowedHosts: ["api.stripe.com"] },
  },
});
await sandbox.shell(
  `curl -s https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"`,
);
```

### Leave, and come back

```ts
const sandbox = await Sandbox.create({ ttlSeconds: null }); // no expiry
await sandbox.pause(); // files and memory stay, compute stops

// Tomorrow, from another machine:
const again = await Sandbox.connect(sandbox.id);
await again.resume();
```

Files, terminals, logs, builds, limits, errors and the rest are in the
**[TypeScript guide](ts/README.md)** and the **[Python guide](py/README.md)**.
There's a complete program for each job, too, in [TypeScript](ts/examples) and in
[Python](py/examples).

## Working with a coding agent?

The TypeScript guide ships inside the package. Add this to your `AGENTS.md`:

```md
Run untrusted or experimental code in a Beyond sandbox with `@beyond.dev/sdk`.
Read `node_modules/@beyond.dev/sdk/README.md` before you use it.
```

Every option is typed. Every error carries a `code` to branch on and a `hint`
that says what to do next.

## In this repo

| Path                            | What it is                                       |
| ------------------------------- | ------------------------------------------------ |
| [`ts`](ts)                      | `@beyond.dev/sdk`, for TypeScript and JavaScript |
| [`py`](py)                      | `beyond-sdk`, for Python                         |
| [`specs`](specs)                | The API documents its types are generated from   |
| [ARCHITECTURE](ARCHITECTURE.md) | How it fits together                             |
| [CONTRIBUTING](CONTRIBUTING.md) | Set up, test, open a pull request                |

[MIT](LICENSE)
