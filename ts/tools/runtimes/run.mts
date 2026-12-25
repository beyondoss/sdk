// Runs `ts/e2e/runtimes/scenario.ts` against real Beyond on each runtime, with
// the packed package installed as a user would install it. It fails unless each
// runtime does what `expected` says, which is what the README says.
//
//   mise run test:runtimes:ts [-- node bun workers edge]
import { EdgeVM } from "@edge-runtime/vm";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire, isBuiltin } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { rolldown } from "rolldown";

const root = resolve(import.meta.dirname, "../../..");
const sources = join(root, "ts/e2e/runtimes");
const exec = promisify(execFile);
/** The date whose Workers behaviour is tested. */
const COMPATIBILITY_DATE = "2026-12-01";

interface Step {
  readonly step: string;
  readonly ok: boolean;
  readonly detail: string | undefined;
}

interface Runtime {
  readonly name: string;
  readonly kind: "node" | "bun" | "workers" | "edge";
  readonly version: string;
}

/** The oldest Node the package allows, then each supported line. */
const runtimes: readonly Runtime[] = [
  { name: "node 22.14", kind: "node", version: "22.14.0" },
  { name: "node 24", kind: "node", version: "24.15.0" },
  { name: "node 26", kind: "node", version: "26.15.0" },
  { name: "bun 1.5", kind: "bun", version: "1.5.0" },
  { name: "workers", kind: "workers", version: "1.20261217.1" },
  { name: "edge", kind: "edge", version: "5.0.0" },
];

/** The steps a runtime is known not to do. Everything else must pass. */
const expected: Readonly<Record<Runtime["kind"], readonly string[]>> = {
  node: [],
  bun: [],
  workers: ["wait"],
  edge: ["import"],
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const apiKey = process.env["BEYOND_API_KEY"];
const baseUrl = process.env["BEYOND_BASE_URL"];
if (!apiKey || !baseUrl) {
  fail("BEYOND_API_KEY and BEYOND_BASE_URL must be set.");
}
delete process.env["BEYOND_NODE_KEY"];
const run = `rt-${Math.floor(Date.now() / 1000).toString(36)}-${
  randomBytes(2).toString("hex")
}`;

const wanted = process.argv.slice(2);
const chosen = runtimes.filter((r) =>
  wanted.length === 0 || wanted.includes(r.kind)
);
if (chosen.length === 0) fail("Runtimes are: node, bun, workers, edge.");

const redact = (text: string): string => text.replaceAll(apiKey, "<key>");

/** Also reads what is not enumerable, such as an error's `cause`. */
function property(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const found: unknown = Reflect.get(value, name);
  return found;
}

/** What a runner answered, checked. */
function stepsOf(answer: unknown): readonly Step[] {
  const failed = property(answer, "failed");
  if (typeof failed === "string") {
    return [{ step: "import", ok: false, detail: redact(failed) }];
  }
  const steps = property(answer, "steps");
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("The runner named no step.");
  }
  const read = steps.map((one: unknown): Step => {
    const detail = property(one, "detail");
    return {
      step: String(property(one, "step")),
      ok: property(one, "ok") === true,
      detail: typeof detail === "string" ? redact(detail) : undefined,
    };
  });
  return [{ step: "import", ok: true, detail: undefined }, ...read];
}

/** A project of a user's own, with the packed package in it. */
async function consumer(): Promise<string> {
  const { stdout } = await exec("node", [join(root, "scripts/pack.mts")], {
    cwd: root,
  });
  const packed = join(root, stdout.trim().split("\n").at(-1) ?? "");
  const dir = await mkdtemp(join(tmpdir(), "beyond-runtimes-"));
  await writeFile(
    join(dir, "package.json"),
    `{ "private": true, "type": "module" }\n`,
  );
  await writeFile(
    join(dir, ".npmrc"),
    "ignore-scripts=true\nmin-release-age=3\nmin-release-age-exclude[]=@beyond.dev/*\n",
  );
  await exec("npm", ["install", "--no-audit", "--no-fund", packed], {
    cwd: dir,
  });
  await rm(packed);
  for (const file of ["scenario.ts", "process.ts", "worker.ts"]) {
    await copyFile(join(sources, file), join(dir, file));
  }
  return dir;
}

async function inProcess(dir: string, runtime: Runtime): Promise<unknown> {
  const build = await rolldown({
    input: join(dir, "process.ts"),
    platform: "node",
    external: ["@beyond.dev/sdk"],
  });
  await build.write({ file: join(dir, "main.mjs"), format: "esm" });
  const { stdout } = await exec(
    "mise",
    [
      "exec",
      `${runtime.kind}@${runtime.version}`,
      "--",
      runtime.kind,
      "main.mjs",
    ],
    {
      cwd: dir,
      env: { ...process.env, RUNTIME_RUN: run },
      timeout: 600_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
}

/** The workerd binary of this platform. */
function workerd(): string {
  const os = process.platform === "darwin" ? "darwin" : "linux";
  const cpu = process.arch === "arm64" ? "arm64" : "64";
  const manifest = createRequire(import.meta.url).resolve(
    `@cloudflare/workerd-${os}-${cpu}/package.json`,
  );
  return join(manifest, "..", "bin", "workerd");
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  await new Promise((done) => server.close(done));
  if (typeof address !== "object" || address === null) fail("No free port.");
  return address.port;
}

async function inWorkers(dir: string): Promise<unknown> {
  const build = await rolldown({
    input: join(dir, "worker.ts"),
    platform: "neutral",
    external: [/^node:/],
    resolve: {
      conditionNames: ["workerd", "worker", "browser", "import", "default"],
      mainFields: ["module", "main"],
    },
  });
  await build.write({ file: join(dir, "worker.mjs"), format: "esm" });
  // The key is read from the environment: it is never written down.
  await writeFile(
    join(dir, "config.capnp"),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = (
      modules = [(name = "worker.mjs", esModule = embed "worker.mjs")],
      compatibilityDate = "${COMPATIBILITY_DATE}",
      compatibilityFlags = ["nodejs_compat"],
      bindings = [
        (name = "BEYOND_API_KEY", fromEnvironment = "BEYOND_API_KEY"),
        (name = "BEYOND_BASE_URL", fromEnvironment = "BEYOND_BASE_URL"),
        (name = "RUNTIME_RUN", fromEnvironment = "RUNTIME_RUN"),
      ],
    )),
    (name = "internet", network = (
      allow = ["public", "private", "local"],
      tlsOptions = (trustBrowserCas = true),
    )),
  ],
  sockets = [(name = "http", http = (), service = "main")],
);
`,
  );
  const address = `127.0.0.1:${await freePort()}`;
  const server = spawn(
    workerd(),
    ["serve", "config.capnp", `--socket-addr=http=${address}`],
    {
      cwd: dir,
      env: { ...process.env, RUNTIME_RUN: run },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  server.stdout.on("data", (chunk) => log += String(chunk));
  server.stderr.on("data", (chunk) => log += String(chunk));
  try {
    for (let tries = 0;; tries++) {
      if (server.exitCode !== null || tries === 100) {
        return { failed: `workerd did not start: ${log.slice(0, 2000)}` };
      }
      await sleep(200);
      const answer = await fetch(`http://${address}/`, {
        signal: AbortSignal.timeout(600_000),
      }).catch((error: unknown) => {
        if (property(property(error, "cause"), "code") === "ECONNREFUSED") {
          return undefined;
        }
        throw new Error(
          `${String(error)}: ${String(property(error, "cause"))}. workerd: ${
            log.slice(0, 2000)
          }`,
        );
      });
      if (answer !== undefined) {
        const body = await answer.text();
        if (!answer.ok) {
          return { failed: `${body} ${log.slice(0, 2000)}` };
        }
        return JSON.parse(body);
      }
    }
  } finally {
    server.kill();
  }
}

/**
 * Builds as an edge deploy does, where a Node module is an error, then runs in
 * the Edge Runtime.
 */
async function inEdge(dir: string): Promise<unknown> {
  const node = new Map<string, Set<string>>();
  const build = await rolldown({
    input: join(dir, "process.ts"),
    platform: "neutral",
    resolve: {
      conditionNames: ["edge-light", "worker", "browser", "import", "default"],
      mainFields: ["module", "main"],
    },
    plugins: [{
      name: "no-node-modules",
      resolveId(id, importer) {
        if (!isBuiltin(id)) return null;
        const from = relative(join(dir, "node_modules"), importer ?? "");
        const pkg = from.split("/").slice(0, from.startsWith("@") ? 2 : 1)
          .join("/");
        const names = node.get(pkg) ?? new Set();
        node.set(pkg, names.add(id));
        return { id, external: true };
      },
    }],
  });
  const { output } = await build.generate({ format: "esm" });
  if (node.size > 0) {
    const found = [...node].map(([pkg, names]) =>
      `${pkg} imports ${[...names].toSorted().join(", ")}`
    );
    return { failed: `Node modules are not there: ${found.join("; ")}` };
  }
  const vm = new EdgeVM();
  vm.evaluate(output[0].code);
  return { failed: "The bundle loaded: write the runner that calls it." };
}

const dir = await consumer();
const results: [Runtime, readonly Step[]][] = [];
try {
  for (const runtime of chosen) {
    console.log(`\n${runtime.name} (${runtime.version}), run ${run}`);
    let steps: readonly Step[];
    try {
      steps = stepsOf(
        runtime.kind === "workers"
          ? await inWorkers(dir)
          : runtime.kind === "edge"
          ? await inEdge(dir)
          : await inProcess(dir, runtime),
      );
    } catch (error) {
      steps = [{ step: "run", ok: false, detail: redact(String(error)) }];
    }
    results.push([runtime, steps]);
    for (const { step, ok, detail } of steps) {
      console.log(
        `  ${ok ? "pass" : "FAIL"} ${step}${detail ? `: ${detail}` : ""}`,
      );
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
  // Whatever a failed or killed step left behind.
  try {
    const { stdout } = await exec(
      "node",
      [join(root, "ts/e2e/kit/sweep.ts"), "--run", run],
      { cwd: root },
    );
    if (stdout !== "") console.log(`\nswept:\n${stdout}`);
  } catch (error) {
    console.error(
      `\nNot swept. Run \`mise run e2e:sweep -- --run ${run}\`.\n${
        redact(String(error))
      }`,
    );
    process.exitCode = 1;
  }
}

const surprises = results.flatMap(([runtime, steps]) => {
  const failed = steps.filter((s) => !s.ok).map((s) => s.step);
  return failed.join() === expected[runtime.kind].join()
    ? []
    : [`${runtime.name} failed [${failed.join(", ")}]`];
});
if (surprises.length > 0) {
  console.error(`\nNot what is expected:\n${surprises.join("\n")}`);
  process.exitCode = 1;
}
