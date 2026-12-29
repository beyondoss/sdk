// Every mistake here must fail to compile, once, for the reason its `expect`
// line gives. `check.ts` compares them. Each block is checked on its own, so a
// mistake that starts compiling, or fails for another reason, is reported.
import {
  beyond,
  type Build,
  type EnvVar,
  isBeyondError,
  type Job,
  type LogEntry,
  Sandbox,
  type SandboxState,
  Snapshot,
  Volume,
} from "@beyond.dev/sdk";

declare const sandbox: Sandbox;
declare const state: SandboxState;
declare const key: string;

// mistake: secret-without-hosts
// expect: TS2322 Property 'secret' is missing
export const a: EnvVar = { value: key };
// The fix compiles:
export const a2: EnvVar = { value: key, allowedHosts: ["a.example"] };

// mistake: secret-with-empty-hosts
// expect: TS2322 Source has 0 element(s) but target requires 1
export const b: EnvVar = { value: key, allowedHosts: [] };
// The fix compiles:
export const b2: EnvVar = {
  value: key,
  secret: true,
  allowedHosts: ["a.example"],
};

// mistake: secret-marked-without-hosts
// expect: TS2322 Property 'allowedHosts' is missing
export const a3: EnvVar = { value: key, secret: true };

// mistake: hosts-on-a-setting
// expect: TS2322 Type 'string[]' is not assignable to type 'readonly [string, ...string[]]'
export const c: EnvVar = {
  value: "8080",
  secret: false,
  allowedHosts: ["a.example"],
};
// The fix compiles:
export const c2: EnvVar = { value: "8080", secret: false };

// mistake: plain-string-as-variable
// expect: TS2322 Type 'string' is not assignable to type 'EnvVar'
export const d = Sandbox.create({ envVars: { PORT: "8080" } });
// The fix compiles:
export const d2 = Sandbox.create({
  envVars: { PORT: { value: "8080", secret: false } },
});

// mistake: from-with-other-fields
// expect: TS2322 is not assignable to type 'undefined'
export const e: EnvVar = { from: "groups.ai.KEY", secret: false };
// The fix compiles:
export const e2: EnvVar = { from: "groups.ai.KEY" };

// mistake: cpu-size-on-a-memory-fork
// expect: TS2345 Property 'mode' is missing
export const f = sandbox.fork({ vcpus: 2 });
// The fix compiles:
export const f2 = sandbox.fork({ mode: "filesystem", vcpus: 2 });

// mistake: snapshot-and-template
// expect: TS2322 Type 'string' is not assignable to type 'undefined'
export const g = Sandbox.create({ snapshotId: "s", template: "web" });
// The fix compiles:
export const g2 = Sandbox.create({ template: "web" });
// A source that may not be there, as it usually is not:
declare const maybe: string | undefined;
export const g3 = Sandbox.create({ snapshotId: maybe });
export const g4 = Sandbox.create({ template: maybe });

// mistake: unknown-option
// expect: TS2353 'timeoutMs' does not exist
export const h = Sandbox.create({ timeoutMs: 60_000 });
// The fix compiles:
export const h2 = Sandbox.create({ waitTimeoutMs: 60_000 });

// mistake: wrong-type
// expect: TS2322 Type 'string' is not assignable to type 'number'
export const i = Sandbox.create({ memoryMb: "4GB" });
// The fix compiles:
export const i2 = Sandbox.create({ memoryMb: 4096 });

// mistake: wrong-unit
// expect: TS2353 'timeoutSeconds' does not exist
export const j = sandbox.exec("make", [], { timeoutSeconds: 60 });
// The fix compiles:
export const j2 = sandbox.exec("make", [], { timeoutMs: 60_000 });

// mistake: field-of-another-state
// expect: TS2339 Property 'errorMessage' does not exist
export const k = state.errorMessage;
// The fix compiles:
export const k2 = state.status === "failed" ? state.errorMessage : undefined;

// mistake: unhandled-unknown-log-entry
// expect: TS2322 Type 'LogUnknown' is not assignable to type 'never'
export function entryKind(e: LogEntry): string {
  switch (e.type) {
    case "line":
    case "started":
    case "exited":
    case "gap":
      return e.type;
    default: {
      const unreachable: never = e;
      return unreachable;
    }
  }
}
// The fix compiles:
export const entryKind2 = (e: LogEntry): string =>
  e.type === "unknown" ? e.kind : e.type;

// mistake: unhandled-new-status
// expect: TS2322 Type '"unknown"' is not assignable to type 'never'
export function label(s: SandboxState): string {
  switch (s.status) {
    case "starting":
    case "active":
    case "degraded":
    case "inactive":
    case "paused":
    case "failed":
    case "stopping":
    case "draining":
    case "deleting":
    case "deleted":
      return s.status;
    default: {
      const unreachable: never = s.status;
      return unreachable;
    }
  }
}

// mistake: field-of-another-error
// expect: TS2339 Property 'result' does not exist
export function m(error: unknown): number | undefined {
  return isBeyondError(error, "paused") ? error.result.exitCode : undefined;
}

// mistake: dispose-a-sandbox-you-only-connected-to
// expect: TS2851 must be either an object with a '[Symbol.asyncDispose]()'
export async function n(): Promise<void> {
  await using other = await Sandbox.connect("id");
  void other;
}

// mistake: tags-without-a-template
// expect: TS2345 Property 'template' is missing
export const o = sandbox.snapshot({ tags: ["prod"] });
// The fix compiles:
export const o2 = sandbox.snapshot({ template: "web", tags: ["prod"] });

// mistake: repository-with-a-snapshot
// expect: TS2322 Type '{ url: string; }' is not assignable to type 'undefined'
export const p = Sandbox.create({
  snapshotId: "s",
  repo: { url: "https://github.com/a/b" },
});
// The fix compiles:
export const p2 = Sandbox.create({ repo: { url: "https://github.com/a/b" } });

// mistake: support-request-without-a-message
// expect: TS2554 Expected 1-2 arguments, but got 0
export const q = beyond.supportRequests.create();
// The fix compiles:
export const q2 = beyond.supportRequests.create("We launch soon.");

// mistake: support-limit-that-is-not-a-name
// expect: TS2322 Type 'number' is not assignable to type 'CountedLimit | undefined'
export const q3 = beyond.supportRequests.create("More.", { limit: 3 });
// The fix compiles, with a refusal's limit as it is:
export const q4 = (error: unknown) =>
  isBeyondError(error, "plan_limit")
    ? beyond.supportRequests.create("More.", { limit: error.limit })
    : undefined;

// mistake: resize-a-job-that-may-have-no-terminal
// expect: TS2339 Property 'resize' does not exist on type 'Job'
export async function r(job: Job): Promise<void> {
  await job.resize(80, 24);
}
// The fix compiles:
export async function r2(job: Job): Promise<void> {
  if (job.terminal) await job.resize(80, 24);
}

// mistake: etag-that-was-not-asked-for
// expect: TS2339 Property 'etag' does not exist on type 'FileStat'
export async function s2(): Promise<void> {
  const seen = await sandbox.files.stat("a");
  if (seen) await sandbox.files.write("a", "", { ifUnchanged: seen.etag });
}
// The fix compiles:
export async function s3(): Promise<void> {
  const seen = await sandbox.files.stat("a", { etag: true });
  if (seen) await sandbox.files.write("a", "", { ifUnchanged: seen.etag });
}

// mistake: env-group-project-first
// expect: TS2559 Type '"g"' has no properties in common with type 'EnvGroupOptions'
export const u = beyond.envGroups.get("app", "g");
// The fix compiles:
export const u2 = beyond.envGroups.get("g", { appId: "app" });

// mistake: collected-text-taken-as-bytes
// expect: TS2322 Type 'string' is not assignable to type 'Uint8Array
export async function v(job: Job): Promise<Uint8Array> {
  return (await job.collect({ encoding: "utf8" })).stdout;
}

// mistake: output-callback-on-a-build-start
// expect: TS2322 is not assignable to type 'undefined'
export const w = beyond.builds.start("web", {
  setup: "true",
  onOutput: (text: string) => void text,
});
// The fix compiles:
export const w2 = beyond.builds.start("web", { setup: "true" });

// mistake: cursor-on-a-stored-log-count
// expect: TS2322 Type 'string' is not assignable to type 'never'
export const x = beyond.logs.count(
  { appId: "a" },
  {
    start: new Date(0),
    end: new Date(),
    calculations: [{ op: "count" }],
    cursor: "c",
  },
);

// mistake: unknown-option-of-a-job-start
// expect: TS2769 'bogus' does not exist
export async function y(): Promise<string> {
  const job = await sandbox.jobs.start("make", [], { bogus: 1 });
  return job.id;
}

// end

// mistake: note-without-a-template
// expect: TS2345 Property 'template' is missing
export const noted = sandbox.snapshot({ note: "before the upgrade" });
// The fix compiles:
export const noted2 = sandbox.snapshot({
  template: "web",
  note: "before the upgrade",
});

// mistake: volume-by-name-and-by-id
// expect: TS2322 is not assignable to type 'VolumeMount'
export const byBoth = Sandbox.create({
  volumes: [{ name: "w", volumeId: "v", path: "/w" }],
});
// The fix compiles:
export const byName = Sandbox.create({
  volumes: [{ name: "w", path: "/w" }],
});
export const byId = Sandbox.create({
  volumes: [{ volumeId: "v", path: "/w" }],
});

// mistake: volume-by-neither
// expect: TS2322 Property 'volumeId' is missing
export const byNeither = Sandbox.create({ volumes: [{ path: "/w" }] });

// mistake: shared-volume
// expect: TS2353 'shared' does not exist
export const sharedVolume = Volume.create({ name: "w", shared: true });
// The fix compiles:
export const plainVolume = Volume.create({ name: "w" });

// mistake: read-only-mount
// expect: TS2353 'readOnly' does not exist
export const readOnly = Sandbox.create({
  volumes: [{ name: "w", path: "/w", readOnly: true }],
});

// States narrow: a check gives the fields of that state, and no others.

// mistake: word-of-a-status-the-sdk-knows
// expect: TS2551 Property 'apiStatus' does not exist
export const word = state.status === "failed" ? state.apiStatus : undefined;
// The fix compiles:
export const word2: string | undefined = state.status === "unknown"
  ? state.apiStatus
  : undefined;

// mistake: size-of-a-snapshot-not-ready
// expect: TS2339 Property 'sizeBytes' does not exist
export const size = (s: Snapshot): number =>
  s.state.status === "failed" ? s.state.sizeBytes : 0;
// The fix compiles:
export const size2 = (s: Snapshot): number =>
  s.state.status === "ready" ? s.state.sizeBytes : 0;

// mistake: snapshot-of-a-failed-build
// expect: TS2339 Property 'snapshotId' does not exist
export const built = (b: Build) =>
  b.state.status === "failed" ? b.state.snapshotId : undefined;
// The fix compiles:
export const built2 = (b: Build): string | undefined =>
  b.state.status === "ready" ? b.state.snapshotId : b.state.status;

// mistake: field-of-another-error-code
// expect: TS2339 Property 'max' does not exist
export const most = (error: unknown) =>
  isBeyondError(error, "start_failed") ? error.max : undefined;
// The fix compiles:
export const most2 = (error: unknown): number | undefined =>
  isBeyondError(error, "plan_limit") ? error.max : undefined;
export const which = (error: unknown): string | undefined =>
  isBeyondError(error) && error.code === "start_failed"
    ? error.sandboxId
    : undefined;

// mistake: exit-code-of-a-job-a-signal-killed
// expect: TS2322 Type 'null' is not assignable to type 'number'
export async function killed(job: Job): Promise<number> {
  const end = await job.wait();
  return end.type === "killed" ? end.exitCode : 0;
}
// The fix compiles:
export async function signalled(job: Job): Promise<string | number> {
  const end = await job.wait();
  if (end.type === "killed") return end.signal;
  return end.type === "exited" ? end.exitCode : "lost";
}

// Results follow the options, with no cast.

// mistake: text-of-a-file-taken-as-bytes
// expect: TS2322 Type 'string' is not assignable to type 'Uint8Array
export const asBytes = async (): Promise<Uint8Array> =>
  await sandbox.files.read("a");
// The fix compiles:
export const bytes2 = async (): Promise<Uint8Array> =>
  await sandbox.files.readBytes("a");
export const text2 = async (): Promise<string> => await sandbox.files.read("a");

// mistake: bytes-of-a-job-taken-as-text
// expect: TS2322 is not assignable to type 'string'
export async function asText(job: Job): Promise<string> {
  return (await job.collect()).stdout;
}
// The fix compiles:
export async function text3(job: Job): Promise<string> {
  return (await job.collect({ encoding: "utf8" })).stdout;
}
export async function chunks(job: Job): Promise<void> {
  for await (const chunk of job.output({ encoding: "utf8" })) {
    const text: string = chunk.data;
    void text;
  }
  for await (const chunk of job.output()) {
    const data: Uint8Array = chunk.data;
    void data;
  }
}

// mistake: stdout-bytes-taken-as-text
// expect: TS2322 is not assignable to type 'string'
export const out = async (): Promise<string> =>
  (await sandbox.exec("true")).stdoutBytes;
// The fix compiles:
export const out2 = async (): Promise<string> =>
  (await sandbox.exec("true")).stdout;

// mistake: api-answer-field-of-the-wrong-type
// expect: TS2322 Type 'string' is not assignable to type 'number'
export const keyId = async (): Promise<number> =>
  (await beyond.api.GET("/v1/node-key")).key_id;
// The fix compiles:
export const keyId2 = async (): Promise<string> =>
  (await beyond.api.GET("/v1/node-key")).key_id;

// mistake: api-field-of-another-operation
// expect: TS2339 Property 'public_key' does not exist
export const otherField = async () =>
  (await beyond.api.GET("/v1/apps")).public_key;

// A value the SDK has never seen is its own case, which has to be handled.

// mistake: unhandled-new-snapshot-status
// expect: TS2322 Type '"unknown"' is not assignable to type 'never'
export function ofSnapshot(s: Snapshot): string {
  switch (s.state.status) {
    case "creating":
    case "ready":
    case "failed":
      return s.state.status;
    default: {
      const unreachable: never = s.state.status;
      return unreachable;
    }
  }
}

// mistake: unhandled-new-build-status
// expect: TS2322 Type '"unknown"' is not assignable to type 'never'
export function ofBuild(b: Build): string {
  switch (b.state.status) {
    case "building":
    case "capturing":
    case "ready":
    case "failed":
      return b.state.status;
    default: {
      const unreachable: never = b.state.status;
      return unreachable;
    }
  }
}

// mistake: webhook-secret-as-a-string
// expect: TS2345 is not assignable to parameter of type
export const hook = beyond.connections.setWebhookSecret("id", "whsec");
// The fix compiles:
export const hookNamed = beyond.connections.setWebhookSecret("id", {
  secret: "whsec",
});

// mistake: group-variable-from-another-group
// expect: TS2322 is not assignable to type
export const taken = beyond.envGroups.setAll("a", {
  KEY: { from: "groups.b.KEY" },
});
// The fix compiles:
export const own = beyond.envGroups.setAll("a", {
  KEY: { value: "1", secret: false },
});

// mistake: mixed-cloud-selectors
// expect: TS2322 is not assignable to type
export const mixedCloud = Sandbox.create({
  connections: ["staging"],
  connectionIds: ["1"],
});
// The fix compiles:
export const namedCloud = Sandbox.create({ connections: ["staging"] });
export const explicitCloud = Sandbox.create({ connectionIds: ["1"] });
