// How long real sandboxes take, and how much of it is the SDK's. Each SDK
// measurement has a twin made with bare `fetch`: the same requests in the same
// order, so the difference is what the SDK adds. The two take turns going first.
//
//   mise run speed:ts [-- --sandboxes 30 --commands 200]
//
// Numbers mean something only from a quiet machine with a short, steady path to
// the API. It creates sandboxes one at a time, and deletes each.
import { Beyond, type Sandbox } from "@beyond.dev/sdk";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { loadavg } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

if (existsSync(".env")) process.loadEnvFile(".env");

const { values } = parseArgs({
  options: {
    sandboxes: { type: "string", default: "30" },
    commands: { type: "string", default: "200" },
  },
});

function count(name: string, given: string): number {
  const value = Number(given);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${name} must be a whole number from 1.`);
  }
  return value;
}

const sandboxCount = count("sandboxes", values.sandboxes);
const commandCount = count("commands", values.commands);
const apiKey = process.env["BEYOND_API_KEY"] ?? "";
const baseUrl = process.env["BEYOND_BASE_URL"] ?? "https://api.beyond.dev";
if (apiKey === "") throw new Error("BEYOND_API_KEY is not set.");

const run = `speed-${Date.now().toString(36)}`;
const options = { ttlSeconds: 600, labels: { "sdk-e2e": run } };

/** The body the SDK last sent to create a sandbox, for the bare twin. */
let createBody = "";
const beyond = new Beyond({
  fetch: async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (
      init?.method === "POST" && url.endsWith("/v1/sandboxes")
      && typeof init.body === "string"
    ) createBody = init.body;
    return await fetch(input, init);
  },
});

function text(value: unknown, name: string): string {
  const found: unknown = typeof value === "object" && value !== null
    ? Reflect.get(value, name)
    : undefined;
  if (typeof found !== "string") throw new Error(`The answer has no ${name}.`);
  return found;
}

async function api(method: string, path: string, body?: string) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    redirect: "error",
    headers: {
      "x-api-key": apiKey,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body ?? null,
  });
  const answer = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} answered ${response.status}: ${answer}`);
  }
  const parsed: unknown = answer === "" ? undefined : JSON.parse(answer);
  return parsed;
}

interface Door {
  readonly url: URL;
  readonly headers: Readonly<Record<string, string>>;
}

/** One command with bare `fetch`. A 503 ran nothing, so it is asked again. */
async function bareExec(door: Door): Promise<void> {
  for (let pause = 100;; pause = Math.min(pause * 2, 250)) {
    const response = await fetch(door.url, {
      method: "POST",
      redirect: "error",
      headers: door.headers,
      body: JSON.stringify({ command: "true", args: [] }),
    });
    const answer = await response.text();
    if (response.ok) {
      JSON.parse(answer);
      return;
    }
    if (response.status !== 503) {
      throw new Error(`exec answered ${response.status}: ${answer}`);
    }
    await sleep(pause);
  }
}

async function doorOf(id: string, traffic: string | undefined): Promise<Door> {
  const minted = await api("POST", `/v1/sandboxes/${id}/exec-token`, "{}");
  return {
    url: new URL("v1/exec", text(minted, "exec_url").replace(/\/?$/, "/")),
    headers: {
      authorization: `Bearer ${text(minted, "token")}`,
      "content-type": "application/json",
      ...(traffic === undefined
        ? {}
        : { "beyond-traffic-access-token": traffic }),
    },
  };
}

/** Time to the first command's answer, with bare `fetch`. */
async function bareFirst(): Promise<number> {
  const body: unknown = JSON.parse(createBody);
  if (typeof body !== "object" || body === null) throw new Error("No body.");
  const name = `speed-${randomBytes(6).toString("hex")}`;
  const started = performance.now();
  const made = await api(
    "POST",
    "/v1/sandboxes",
    JSON.stringify({ ...body, name }),
  );
  const id = text(made, "id");
  try {
    const traffic: unknown = Reflect.get(Object(made), "traffic_access_token");
    const door = doorOf(
      id,
      typeof traffic === "string" ? traffic : undefined,
    );
    for (let state = made; text(state, "status") !== "active";) {
      if (text(state, "status") === "failed") throw new Error("Start failed.");
      state = await api("GET", `/v1/sandboxes/${id}?wait=active`);
    }
    await bareExec(await door);
    return performance.now() - started;
  } finally {
    await api("DELETE", `/v1/sandboxes/${id}`);
  }
}

async function sdkFirst(): Promise<number> {
  const started = performance.now();
  await using sandbox = await beyond.sandboxes.create(options);
  await sandbox.exec("true");
  return performance.now() - started;
}

async function timed(work: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await work();
  return performance.now() - started;
}

interface Pair {
  readonly sdk: number;
  readonly bare: number;
}

/** `n` pairs, the two taking turns going first. */
async function pairs(
  n: number,
  sdk: () => Promise<number>,
  bare: () => Promise<number>,
): Promise<Pair[]> {
  const out: Pair[] = [];
  for (let i = 0; i < n; i++) {
    if (i % 2 === 0) {
      const first = await sdk();
      out.push({ sdk: first, bare: await bare() });
    } else {
      const first = await bare();
      out.push({ sdk: await sdk(), bare: first });
    }
  }
  return out;
}

function percentile(samples: readonly number[], p: number): number {
  const sorted = samples.toSorted((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1] ?? Number.NaN;
}

function report(title: string, measured: readonly Pair[]): void {
  const row = (name: string, samples: readonly number[]) => ({
    [title]: name,
    n: samples.length,
    "p50 ms": Number(percentile(samples, 0.5).toFixed(2)),
    "p95 ms": Number(percentile(samples, 0.95).toFixed(2)),
  });
  console.table([
    row("SDK", measured.map((m) => m.sdk)),
    row("bare fetch", measured.map((m) => m.bare)),
    row("SDK minus bare, per pair", measured.map((m) => m.sdk - m.bare)),
  ]);
}

console.log(`run ${run}, load average ${loadavg().join(" ")}`);
// One of each first, unmeasured: it opens connections and records the body.
await sdkFirst();
await bareFirst();
report("time to first command", await pairs(sandboxCount, sdkFirst, bareFirst));

{
  await using sandbox: Sandbox & AsyncDisposable = await beyond.sandboxes
    .create(options);
  await sandbox.exec("true");
  const door = await doorOf(
    sandbox.id,
    sandbox.trafficAccessToken?.reveal(),
  );
  await bareExec(door);
  report(
    "one command",
    await pairs(
      commandCount,
      () => timed(() => sandbox.exec("true")),
      () => timed(() => bareExec(door)),
    ),
  );
}
console.log(`load average ${loadavg().join(" ")}`);
