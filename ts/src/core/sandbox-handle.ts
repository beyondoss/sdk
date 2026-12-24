// One sandbox: what was last read of it, and the calls on it.
import type { CallOptions, Redacted, WaitingOptions } from "../common.js";
import type { SandboxEnv } from "../env.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type { Files } from "../files.js";
import type { ForkOptions, Forks } from "../forks.js";
import type { Jobs } from "../jobs.js";
import type { LogCounts, LogField, Logs } from "../logs.js";
import type { PreviewLink, PreviewOptions } from "../network.js";
import type { SandboxConnections } from "../network.js";
import type {
  Activity,
  ExecToken,
  LifecycleOperation,
  OwnedSandbox,
  Sandbox,
  SandboxChanges,
  SandboxState,
  SshCertificate,
  UpdateOptions,
} from "../sandbox.js";
import type { ReadySnapshot, SnapshotOptions } from "../snapshots.js";
import type { Metrics, MetricsOptions, StatusEventsOptions } from "../usage.js";
import { ExecAccess, mintToken } from "./access.js";
import type { Core } from "./core.js";
import { sandboxEnv } from "./env.js";
import { failWith, notBuilt } from "./fail.js";
import { forkSandbox } from "./fork.js";
import { sandboxEvents, sandboxMetrics } from "./history.js";
import { defined, oneOf } from "./json.js";
import { redact } from "./redacted.js";
import { sandboxState, type WireSandbox } from "./sandbox-state.js";
import { takeSnapshot } from "./snapshot-handle.js";
import { connections, files, jobs } from "./unbuilt.js";
import { poll, withDeadline } from "./wait.js";

type Transition = "pause" | "resume" | "restart";

const changeNotApplied = [
  "ports_not_applied",
  "public_traffic_not_applied",
  "outbound_not_applied",
] as const;

/** Whether a `pause` or `resume` has nothing left to do. */
function reached(operation: Transition, wire: WireSandbox): boolean {
  if (wire.pending_action !== undefined) return false;
  if (operation === "pause") return wire.status === "paused";
  return operation === "resume"
    && (wire.status === "active" || wire.status === "degraded"
      || wire.status === "inactive");
}

/** A failure the API recorded for this operation since `before`. */
function newFailure(
  wire: WireSandbox,
  before: string | undefined,
  operations: readonly string[],
): NonNullable<WireSandbox["last_failure"]> | undefined {
  const failure = wire.last_failure;
  return failure !== undefined && failure.at !== before
      && operations.includes(failure.operation)
    ? failure
    : undefined;
}

function dateOf(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

/** A sandbox that never started is still there until it is deleted. */
function kept(id: string): string {
  return `It still exists: reach it with connect("${id}") and delete() it.`;
}

export class SandboxHandle implements Sandbox {
  readonly id: string;
  readonly name: string;
  readonly #core: Core;
  readonly #access: ExecAccess;
  #state: SandboxState;
  #traffic: Redacted | null = null;
  #previewUrl: string | undefined;
  #portUrls: Readonly<Record<string, string>> = {};
  /** A list leaves out the URLs and the traffic token. */
  #listed: boolean;

  constructor(core: Core, wire: WireSandbox, listed = false) {
    this.#core = core;
    this.id = wire.id;
    this.name = wire.name;
    this.#access = new ExecAccess(core.api, wire.id);
    this.#listed = listed;
    this.#state = sandboxState(wire);
    this.#absorb(wire);
  }

  /** For the engine: the address and token of this sandbox. */
  get execAccess(): ExecAccess {
    return this.#access;
  }

  get state(): SandboxState {
    return this.#state;
  }

  get expiresAt(): Date | null {
    return this.#state.expiresAt;
  }

  toJSON(): { id: string; name: string; state: SandboxState } {
    return { id: this.id, name: this.name, state: this.#state };
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `Sandbox { id: '${this.id}', name: '${this.name}', status: '${this.#state.status}' }`;
  }

  #absorb(wire: WireSandbox): void {
    this.#state = sandboxState(wire);
    if (wire.preview_url !== undefined) this.#previewUrl = wire.preview_url;
    if (wire.port_urls !== undefined) this.#portUrls = wire.port_urls;
    if (wire.traffic_access_token !== undefined) {
      this.#traffic = redact(wire.traffic_access_token);
    }
    if (wire.public_traffic === true) this.#traffic = null;
  }

  #path(): { sandbox_id: string } {
    return { sandbox_id: this.id };
  }

  /** Read the sandbox. `hold` waits server-side while it is starting. */
  async read(
    signal: AbortSignal | undefined,
    hold = false,
  ): Promise<WireSandbox> {
    const wire = await this.#core.api.GET("/v1/sandboxes/{sandbox_id}", {
      params: {
        path: this.#path(),
        ...(hold ? { query: { wait: "active" as const } } : {}),
      },
      signal,
    });
    this.#listed = false;
    this.#absorb(wire);
    return wire;
  }

  /**
   * Waits out `starting`. With `orThrow`, anything but a running sandbox is
   * `start_failed`.
   */
  async started(signal: AbortSignal, orThrow: boolean): Promise<void> {
    let hold = true;
    await poll(signal, async () => {
      if (this.#state.status === "starting" || this.#listed) {
        try {
          await this.read(signal, hold);
        } catch (error) {
          // The server has too many waits open: read without one.
          if (
            !hold
            || !(isBeyondError(error, "rate")
              || isBeyondError(error, "unavailable"))
          ) throw error;
          hold = false;
        }
      }
      return this.#state.status === "starting"
        ? undefined
        : { value: undefined };
    });
    if (!orThrow) return;
    const state = this.#state;
    if (state.status === "failed") {
      throw failWith(
        "start_failed",
        `Sandbox ${this.id} failed to start: ${state.errorMessage} ${
          kept(this.id)
        }`,
        { sandboxId: this.id },
      );
    }
    if (
      state.status === "deleting" || state.status === "deleted"
      || state.status === "draining" || state.status === "stopping"
    ) {
      throw failWith(
        "start_failed",
        `Sandbox ${this.id} was ${state.status} before it started.`,
        { sandboxId: this.id },
      );
    }
  }

  async refresh(options: CallOptions = {}): Promise<SandboxState> {
    await this.read(options.signal);
    return this.#state;
  }

  async #request(
    operation: Transition,
    signal: AbortSignal,
  ): Promise<WireSandbox | undefined> {
    const params = { path: this.#path() };
    try {
      if (operation === "pause") {
        return await this.#core.api.POST(
          "/v1/sandboxes/{sandbox_id}/pause",
          { params, signal },
        );
      }
      if (operation === "resume") {
        return await this.#core.api.POST(
          "/v1/sandboxes/{sandbox_id}/resume",
          { params, signal },
        );
      }
      return await this.#core.api.POST(
        "/v1/sandboxes/{sandbox_id}/restart",
        {
          params: {
            ...params,
            header: { "Idempotency-Key": crypto.randomUUID() },
          },
          signal,
        },
      );
    } catch (error) {
      if (!isBeyondError(error, "conflict")) throw error;
      // Already there, or already on the way, is not a failure.
      const now = await this.read(signal);
      if (reached(operation, now)) return undefined;
      if (now.pending_action !== operation) throw error;
      return now;
    }
  }

  async #transition(
    operation: Transition,
    options: WaitingOptions,
  ): Promise<void> {
    const what = `${operation} of sandbox ${this.id}`;
    await withDeadline(
      options,
      what,
      { sandboxIds: [this.id] },
      async (signal) => {
        const accepted = await this.#request(operation, signal);
        if (accepted === undefined) return;
        const before = accepted.last_failure?.at;
        await poll(signal, async () => {
          const now = await this.read(signal);
          const failure = newFailure(now, before, [operation]);
          if (failure !== undefined) {
            throw failWith("action_refused", failure.message, { operation });
          }
          if (now.action_timed_out === true) {
            throw failWith(
              "action_timed_out",
              `The ${what} got no confirmation in time.`,
              { operation },
            );
          }
          if (now.pending_action === operation) return undefined;
          if (operation === "restart") {
            await this.started(signal, true);
            return { value: undefined };
          }
          if (reached(operation, now)) return { value: undefined };
          if (operation === "resume" && now.status === "failed") {
            await this.started(signal, true);
          }
          throw failWith(
            "action_refused",
            `The ${what} did not happen: the sandbox is ${this.#state.status}.`,
            { operation },
          );
        });
      },
    );
  }

  pause(options: WaitingOptions = {}): Promise<void> {
    return this.#transition("pause", options);
  }

  resume(options: WaitingOptions = {}): Promise<void> {
    return this.#transition("resume", options);
  }

  restart(options: WaitingOptions = {}): Promise<void> {
    return this.#transition("restart", options);
  }

  async update(
    changes: SandboxChanges,
    options: UpdateOptions = {},
  ): Promise<SandboxState> {
    const { outbound } = changes;
    const body = defined({
      labels: changes.labels,
      vcpus: changes.vcpus,
      memory_mb: changes.memoryMb,
      http_ports: changes.httpPorts === undefined
        ? undefined
        : [...changes.httpPorts],
      public_traffic: changes.publicTraffic,
      outbound: outbound === undefined ? undefined : {
        mode: outbound.mode,
        ...(outbound.mode === "allow_list"
          ? { allow: [...outbound.allow] }
          : {}),
      },
      ttl_seconds: changes.ttlSeconds,
      idle_ttl_seconds: changes.idleTtlSeconds,
    });
    const unfinished = (wire: WireSandbox) =>
      wire.pending_action === "resize"
      || (outbound !== undefined && wire.outbound?.pending === true
        && (wire.status === "active" || wire.status === "degraded"));
    const what = `update of sandbox ${this.id}`;
    await withDeadline(
      options,
      what,
      { sandboxIds: [this.id] },
      async (signal) => {
        let accepted: WireSandbox;
        try {
          accepted = await this.#core.api.PATCH("/v1/sandboxes/{sandbox_id}", {
            params: {
              path: this.#path(),
              ...(options.ifVersion === undefined
                ? {}
                : { header: { "If-Match": `"${options.ifVersion}"` } }),
            },
            body,
            signal,
          });
        } catch (error) {
          if (!changeNotApplied.some((code) => isBeyondError(error, code))) {
            throw error;
          }
          throw failWith(
            "change_not_applied",
            error instanceof Error ? error.message : what,
            {
              saved: Object.entries(changes)
                .filter(([, value]) => value !== undefined)
                .map(([key]) => key),
            },
            { status: 503, cause: error },
          );
        }
        this.#absorb(accepted);
        const before = accepted.last_failure?.at;
        if (!unfinished(accepted)) return;
        await poll(signal, async () => {
          const now = await this.read(signal);
          const failure = newFailure(now, before, ["resize", "outbound_push"]);
          const operation: LifecycleOperation = outbound === undefined
            ? "resize"
            : "outbound_push";
          if (failure !== undefined) {
            throw failWith("action_refused", failure.message, {
              operation: oneOf(["resize", "outbound_push"], failure.operation),
            });
          }
          if (now.action_timed_out === true) {
            throw failWith(
              "action_timed_out",
              `The ${what} got no confirmation in time.`,
              { operation },
            );
          }
          return unfinished(now) ? undefined : { value: undefined };
        });
      },
    );
    return this.#state;
  }

  async delete(options: CallOptions = {}): Promise<void> {
    for (let attempt = 0;; attempt++) {
      try {
        await this.#core.api.DELETE("/v1/sandboxes/{sandbox_id}", {
          params: { path: this.#path() },
          signal: options.signal,
        });
        break;
      } catch (error) {
        if (isBeyondError(error, "not_found")) break;
        // Its status changed under the delete: the API says to send it again.
        if (!isBeyondError(error, "conflict") || attempt === 2) throw error;
      }
    }
    this.#access.forget();
  }

  async activity(options: CallOptions = {}): Promise<Activity> {
    const wire = await this.#core.api.GET(
      "/v1/sandboxes/{sandbox_id}/activity",
      { params: { path: this.#path() }, signal: options.signal },
    );
    return {
      state: oneOf(["active", "idle"], wire.state),
      lastActiveAt: dateOf(wire.last_active_at),
      eligibleAt: dateOf(wire.eligible_at),
      observedAt: dateOf(wire.observed_at),
    };
  }

  #loaded(): void {
    if (this.#listed) {
      throw new BeyondError(
        "bad_input",
        `A listed sandbox has no URLs or traffic token. Call refresh() on ${this.id} first.`,
      );
    }
  }

  url(port?: number): string | null {
    this.#loaded();
    const ports = this.#state.httpPorts;
    const wanted = port ?? ports[0];
    if (wanted === undefined || !ports.includes(wanted)) return null;
    return (wanted === ports[0]
      ? this.#previewUrl
      : this.#portUrls[String(wanted)]) ?? null;
  }

  get trafficAccessToken(): Redacted | null {
    this.#loaded();
    return this.#traffic;
  }

  async previewUrl(options: PreviewOptions = {}): Promise<PreviewLink> {
    try {
      const wire = await this.#core.api.POST(
        "/v1/sandboxes/{sandbox_id}/preview-token",
        {
          params: {
            path: this.#path(),
            query: defined({
              port: options.port,
              ttl_seconds: options.ttlSeconds,
            }),
          },
          signal: options.signal,
        },
      );
      return {
        url: wire.url,
        expiresAt: wire.expires_at === undefined
          ? null
          : new Date(wire.expires_at),
      };
    } catch (error) {
      if (!isBeyondError(error, "already_public")) throw error;
      await this.read(options.signal);
      const url = this.url(options.port);
      if (url === null) throw error;
      return { url, expiresAt: null };
    }
  }

  async execToken(
    options: CallOptions & { expiresAt?: Date | undefined } = {},
  ): Promise<ExecToken> {
    return await mintToken(
      this.#core.api,
      this.id,
      options.expiresAt,
      options.signal,
    );
  }

  async revokeExecTokens(options: CallOptions = {}): Promise<void> {
    this.#access.forget();
    try {
      await this.#core.api.DELETE("/v1/sandboxes/{sandbox_id}/exec-tokens", {
        params: { path: this.#path() },
        signal: options.signal,
      });
    } finally {
      // Anything minted while the revoke was in flight is cancelled too.
      this.#access.forget();
    }
  }

  async sshCertificate(
    options: CallOptions & {
      publicKey: string;
      ttlSeconds?: number | undefined;
    },
  ): Promise<SshCertificate> {
    const wire = await this.#core.api.POST(
      "/v1/sandboxes/{sandbox_id}/ssh-cert",
      {
        params: { path: this.#path() },
        body: defined({
          public_key: options.publicKey,
          ttl_seconds: options.ttlSeconds,
        }),
        signal: options.signal,
      },
    );
    return {
      certificate: wire.certificate,
      principal: wire.principal,
      validUntil: new Date(wire.valid_until),
    };
  }

  fork(options: ForkOptions = {}): Promise<Forks> {
    return forkSandbox(this.#core, this.id, this.#state.appId, options);
  }

  snapshot(options: SnapshotOptions = {}): Promise<ReadySnapshot> {
    return takeSnapshot(this.#core, this.id, options);
  }

  metrics(options: MetricsOptions): Promise<Metrics> {
    return sandboxMetrics(this.#core, this.id, options);
  }

  events(options: StatusEventsOptions) {
    return sandboxEvents(this.#core, this.id, options);
  }

  get env(): SandboxEnv {
    const { appId, tenantId } = this.#state;
    return sandboxEnv(this.#core, { id: this.id, appId, tenantId });
  }

  get connections(): SandboxConnections {
    return connections;
  }

  get jobs(): Jobs {
    return jobs;
  }

  get files(): Files {
    return files;
  }

  get engine(): never {
    return notBuilt("sandbox.engine");
  }

  async exec(): Promise<never> {
    return notBuilt("sandbox.exec()");
  }

  async shell(): Promise<never> {
    return notBuilt("sandbox.shell()");
  }

  stream(): never {
    return notBuilt("sandbox.stream()");
  }

  async upload(): Promise<never> {
    return notBuilt("sandbox.upload()");
  }

  async download(): Promise<never> {
    return notBuilt("sandbox.download()");
  }

  logs(): Logs {
    return notBuilt("sandbox.logs()");
  }

  async countLogs(): Promise<LogCounts> {
    return notBuilt("sandbox.countLogs()");
  }

  async logFields(): Promise<readonly LogField[]> {
    return notBuilt("sandbox.logFields()");
  }

  storedLogs(): never {
    return notBuilt("sandbox.storedLogs()");
  }
}

/** A sandbox this program made, which `await using` deletes. */
export class OwnedSandboxHandle extends SandboxHandle implements OwnedSandbox {
  async [Symbol.asyncDispose](): Promise<void> {
    await this.delete();
  }
}
