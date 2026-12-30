// One sandbox: what was last read of it, and the calls on it.
import { Sandbox as EngineSandbox } from "@beyond.dev/execd";
import type { CallOptions, Paginated, Redacted } from "../common.js";
import type { SandboxEnv } from "../env.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type { Engine, ExecOptions, ExecResult, Frame } from "../exec.js";
import type { Files, Transfer } from "../files.js";
import type { ForkOptions, Forks } from "../forks.js";
import type * as api from "../generated/names.js";
import type { Jobs } from "../jobs.js";
import type {
  LogCountOptions,
  LogCounts,
  LogField,
  Logs,
  LogsOptions,
  StoredLogFilter,
  StoredLogPage,
  StoredLogRow,
} from "../logs.js";
import type { PreviewLink, PreviewOptions } from "../network.js";
import type { SandboxConnections } from "../network.js";
import type {
  Activity,
  ExecToken,
  LifecycleOperation,
  LifecycleOptions,
  OwnedSandbox,
  RestartOptions,
  ResumeOptions,
  Sandbox,
  SandboxChanges,
  SandboxState,
  SshCertificate,
  UpdateOptions,
} from "../sandbox.js";
import type { ReadySnapshot, SnapshotOptions } from "../snapshots.js";
import type { Metrics, MetricsOptions, StatusEventsOptions } from "../usage.js";
import { ExecAccess, mintToken, type Reach } from "./access.js";
import { sandboxConnections } from "./connections.js";
import type { Core } from "./core.js";
import { sandboxEnv } from "./env.js";
import { exec, shell, stream } from "./exec.js";
import { failWith, hinted } from "./fail.js";
import { download, filesOf, upload } from "./files.js";
import { forkSandbox } from "./fork.js";
import { Guest } from "./guest.js";
import { sandboxEvents, sandboxMetrics } from "./history.js";
import { jobsOf } from "./jobs.js";
import { defined, oneOf, type Words } from "./json.js";
import { checkDate, countLogs, liveLogs, logFields } from "./logs.js";
import {
  callKeys,
  checkOptions,
  checkOutbound,
  type Keys,
  waitingKeys,
} from "./options.js";
import { redact } from "./redacted.js";
import { operationOf, sandboxState, wireOutbound } from "./sandbox-state.js";
import { takeSnapshot } from "./snapshot-handle.js";
import { storedLogs } from "./stored-logs.js";
import { abortable } from "./time.js";
import {
  type Keyed,
  type Known,
  outlast,
  poll,
  sendKeyed,
  settle,
  withDeadline,
} from "./wait.js";
import type { WireSandbox } from "./wire.js";
import * as answers from "./wire.js";

type Transition = "pause" | "resume" | "restart";

const activityStates: Words<api.GetSandboxActivityResponse["state"]> = {
  active: true,
  idle: true,
  unknown: true,
};

/** A `PATCH` answered with one of these was saved. */
const changeNotApplied = [
  "ports_not_applied",
  "public_traffic_not_applied",
  "outbound_not_applied",
  "node_unavailable",
] as const;

const lifecycleKeys: Keys<LifecycleOptions> = {
  ...waitingKeys,
  ifVersion: true,
};

const resumeKeys: Keys<ResumeOptions> = {
  ...lifecycleKeys,
  acknowledgeCase: true,
};

const restartKeys: Keys<RestartOptions> = {
  ...lifecycleKeys,
  idempotencyKey: true,
};

const updateKeys: Keys<UpdateOptions> = { ...callKeys, ifVersion: true };

const changeKeys: Keys<SandboxChanges> = {
  labels: true,
  vcpus: true,
  memoryMb: true,
  httpPorts: true,
  publicTraffic: true,
  outbound: true,
  ttlSeconds: true,
  idleTtlSeconds: true,
};

const previewKeys: Keys<PreviewOptions> = {
  ...callKeys,
  port: true,
  ttlSeconds: true,
};

const execTokenKeys: Keys<NonNullable<Parameters<Sandbox["execToken"]>[0]>> = {
  ...callKeys,
  expiresAt: true,
};

const sshKeys: Keys<Parameters<Sandbox["sshCertificate"]>[0]> = {
  ...callKeys,
  publicKey: true,
  ttlSeconds: true,
};

/** Whether a `pause` or `resume` has nothing left to do. */
function reached(operation: Transition, wire: WireSandbox): boolean {
  if (wire.pending_action !== undefined) return false;
  if (operation === "pause") return wire.status === "paused";
  return operation === "resume"
    && (wire.status === "active" || wire.status === "degraded"
      || wire.status === "inactive");
}

/** `If-Match`, when the caller asks to refuse a changed sandbox. */
function ifMatch(version: number | undefined): { "If-Match"?: string } {
  return version === undefined ? {} : { "If-Match": `"${version}"` };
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
  readonly #guest: Guest;
  #state: SandboxState;
  #traffic: Redacted | null = null;
  #previewUrl: string | undefined;
  #execUrl: string | undefined;
  /** The read that fills in what a list left out, shared by those waiting. */
  #detail: Promise<unknown> | undefined;
  #portUrls: Readonly<Record<string, string>> = {};
  /** A list leaves out the URLs and the traffic token. */
  #listed: boolean;
  #engine: Engine | undefined;
  #jobs: Jobs | undefined;
  #files: Files | undefined;

  constructor(core: Core, wire: WireSandbox, listed = false) {
    this.#core = core;
    this.id = wire.id;
    this.name = wire.name;
    this.#access = new ExecAccess(
      core.http,
      wire.id,
      (signal) => this.#reach(signal),
    );
    this.#guest = new Guest(core.http, wire.id, this.#access, {
      reach: (signal) => this.#reach(signal),
      read: async (signal) => {
        await this.read(signal);
        return this.#state;
      },
    });
    this.#listed = listed;
    this.#state = sandboxState(wire);
    this.#absorb(wire);
  }

  async #reach(signal: AbortSignal | undefined): Promise<Reach> {
    if (this.#listed || this.#execUrl === undefined) {
      // Shared, so no caller's signal ends it for the others.
      this.#detail ??= this.read(undefined).finally(() => {
        this.#detail = undefined;
      });
      await abortable(this.#detail, signal);
    }
    return {
      execUrl: this.#execUrl,
      previewUrl: this.#previewUrl,
      httpPorts: this.#state.httpPorts,
      traffic: this.#traffic,
    };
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
    if (wire.exec_url !== undefined) this.#execUrl = wire.exec_url;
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

  /** Read detail, optionally waiting for startup or the required connections. */
  async read(
    signal: AbortSignal | undefined,
    wait?: "active" | "ready",
  ): Promise<WireSandbox> {
    const wire = answers.sandbox(
      await this.#core.api.GET("/v1/sandboxes/{sandbox_id}", {
        params: {
          path: this.#path(),
          ...(wait === undefined ? {} : { query: { wait } }),
        },
        signal,
      }),
    );
    this.#listed = false;
    this.#absorb(wire);
    return wire;
  }

  /**
   * Waits out `starting`. With `orThrow`, anything but a running sandbox is
   * `start_failed`, ending in `advice`.
   */
  async started(
    signal: AbortSignal,
    orThrow: boolean,
    advice = kept(this.id),
  ): Promise<void> {
    await settle(
      signal,
      () => this.#state.status === "starting" || this.#listed,
      (hold) => this.read(signal, hold ? "active" : undefined),
    );
    if (!orThrow) return;
    const state = this.#state;
    if (state.status === "failed") {
      throw failWith(
        "start_failed",
        `Sandbox ${this.id} failed to start: ${state.errorMessage} ${advice}`
          .trimEnd(),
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
    checkOptions("refresh()", options, callKeys);
    await this.read(options.signal);
    return this.#state;
  }

  #send(
    operation: Transition,
    signal: AbortSignal,
    known: Known,
    options: RestartOptions & ResumeOptions,
  ): () => Promise<WireSandbox> {
    const { idempotencyKey, ifVersion, acknowledgeCase } = options;
    const params = { path: this.#path(), header: ifMatch(ifVersion) };
    if (operation === "pause") {
      return async () =>
        answers.sandbox(
          await this.#core.api.POST("/v1/sandboxes/{sandbox_id}/pause", {
            params,
            signal,
          }),
        );
    }
    if (operation === "resume") {
      return async () =>
        answers.sandbox(
          await this.#core.api.POST("/v1/sandboxes/{sandbox_id}/resume", {
            params: {
              ...params,
              query: acknowledgeCase === undefined
                ? {}
                : { acknowledge_case: acknowledgeCase },
            },
            signal,
          }),
        );
    }
    // One key for the call, however often it has to be sent.
    const keyed: Keyed = {
      call: "restart",
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      given: idempotencyKey !== undefined,
    };
    return () =>
      sendKeyed(
        known,
        keyed,
        signal,
        () =>
          this.#core.api.POST("/v1/sandboxes/{sandbox_id}/restart", {
            params: {
              path: params.path,
              header: {
                ...params.header,
                "Idempotency-Key": keyed.idempotencyKey,
              },
            },
            signal,
          }),
        answers.sandbox,
      );
  }

  /**
   * The API's answer to the change, or `undefined` when there is nothing to do.
   * A pause or resume already on its way is this call's too: they are states.
   * A restart is an event, and one that began earlier lacks what the caller
   * changed since, so it is waited out and this call's is sent after it.
   */
  async #request(
    operation: Transition,
    signal: AbortSignal,
    known: Known,
    options: RestartOptions,
  ): Promise<WireSandbox | undefined> {
    const send = this.#send(operation, signal, known, options);
    const read = () => outlast(signal, () => this.read(signal));
    for (let resent = false;;) {
      try {
        return await send();
      } catch (error) {
        if (!isBeyondError(error, "conflict")) throw error;
        // Already there, or already on the way, is not a failure.
        let now = await read();
        if (reached(operation, now)) return undefined;
        if (operation !== "restart") {
          if (now.pending_action !== operation) throw error;
          return now;
        }
        if (now.pending_action === undefined) {
          // What refused it may have ended before the read: once more.
          if (resent) throw error;
          resent = true;
          continue;
        }
        // A timed-out restart may be replaced: the API has just said no.
        if (
          now.pending_action !== "restart" || now.action_timed_out === true
        ) throw error;
        resent = false;
        known.change = "waiting_to_send";
        await poll(signal, async () => {
          now = await read();
          return now.pending_action === "restart"
              && now.action_timed_out !== true
            ? undefined
            : { value: undefined };
        });
      }
    }
  }

  async #transition(
    operation: Transition,
    options: RestartOptions & ResumeOptions,
  ): Promise<void> {
    checkOptions(
      `${operation}()`,
      options,
      { pause: lifecycleKeys, resume: resumeKeys, restart: restartKeys }[
        operation
      ],
    );
    const what = `${operation} of sandbox ${this.id}`;
    const known: Known = { sandboxIds: [this.id] };
    await withDeadline(
      options,
      what,
      known,
      async (signal) => {
        const accepted = await this.#request(
          operation,
          signal,
          known,
          options,
        );
        if (accepted === undefined) return;
        // Its answer came: what fails from here is the waiting.
        known.lost = undefined;
        known.change = "accepted";
        const before = accepted.last_failure?.at;
        await poll(signal, async () => {
          const now = await outlast(signal, () => this.read(signal));
          // While it is pending, a `last_failure` of its own only says that
          // the node is being asked again. What it came to replaces that.
          if (
            now.pending_action === operation && now.action_timed_out !== true
          ) return undefined;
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

  pause(options: LifecycleOptions = {}): Promise<void> {
    return this.#transition("pause", options);
  }

  resume(options: ResumeOptions = {}): Promise<void> {
    return this.#transition("resume", options);
  }

  restart(options: RestartOptions = {}): Promise<void> {
    return this.#transition("restart", options);
  }

  async update(
    changes: SandboxChanges,
    options: UpdateOptions = {},
  ): Promise<SandboxState> {
    checkOptions("update()", changes, changeKeys);
    checkOptions("update()", options, updateKeys);
    if (changes.outbound !== undefined) checkOutbound(changes.outbound);
    const { outbound } = changes;
    const body = defined({
      labels: changes.labels,
      vcpus: changes.vcpus,
      memory_mb: changes.memoryMb,
      http_ports: changes.httpPorts === undefined
        ? undefined
        : [...changes.httpPorts],
      public_traffic: changes.publicTraffic,
      outbound: outbound === undefined ? undefined : wireOutbound(outbound),
      ttl_seconds: changes.ttlSeconds,
      idle_ttl_seconds: changes.idleTtlSeconds,
    });
    const unfinished = (wire: WireSandbox) =>
      wire.pending_action === "resize"
      || (outbound !== undefined && wire.outbound?.pending === true
        && (wire.status === "active" || wire.status === "degraded"));
    const what = `update of sandbox ${this.id}`;
    const known: Known = { sandboxIds: [this.id] };
    await withDeadline(
      options,
      what,
      known,
      async (signal) => {
        let accepted: WireSandbox;
        try {
          accepted = answers.sandbox(
            await this.#core.api.PATCH("/v1/sandboxes/{sandbox_id}", {
              params: {
                path: this.#path(),
                header: ifMatch(options.ifVersion),
              },
              body,
              signal,
            }),
          );
        } catch (error) {
          if (
            !isBeyondError(error)
            || !changeNotApplied.some((code) => error.code === code)
          ) throw error;
          throw failWith(
            "change_not_applied",
            error.message,
            {
              saved: Object.entries(changes)
                .filter(([, value]) => value !== undefined)
                .map(([key]) => key),
            },
            {
              status: error.status,
              requestId: error.requestId,
              cause: error,
            },
          );
        }
        this.#absorb(accepted);
        known.change = "accepted";
        const before = accepted.last_failure?.at;
        if (!unfinished(accepted)) return;
        await poll(signal, async () => {
          const now = await outlast(signal, () => this.read(signal));
          const failure = newFailure(now, before, ["resize", "outbound_push"]);
          const operation: LifecycleOperation = outbound === undefined
            ? "resize"
            : "outbound_push";
          if (failure !== undefined) {
            throw failWith("action_refused", failure.message, {
              operation: operationOf(failure.operation),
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

  async delete(options: UpdateOptions = {}): Promise<void> {
    checkOptions("delete()", options, updateKeys);
    for (let attempt = 0;; attempt++) {
      try {
        await this.#core.api.DELETE("/v1/sandboxes/{sandbox_id}", {
          params: { path: this.#path(), header: ifMatch(options.ifVersion) },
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
    checkOptions("activity()", options, callKeys);
    const wire = answers.activity(
      await this.#core.api.GET(
        "/v1/sandboxes/{sandbox_id}/activity",
        { params: { path: this.#path() }, signal: options.signal },
      ),
    );
    return {
      state: oneOf(activityStates, wire.state),
      freshnessSeconds: wire.freshness_seconds,
      staleAfterSeconds: wire.stale_after_seconds,
      lastActiveAt: dateOf(wire.last_active_at),
      eligibleAt: dateOf(wire.eligible_at),
      observedAt: dateOf(wire.observed_at),
    };
  }

  #loaded(): void {
    if (this.#listed) {
      throw hinted(
        new BeyondError(
          "bad_input",
          `A listed sandbox has no URLs or traffic token: ${this.id}.`,
        ),
        "Call refresh() on it first.",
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
    checkOptions("previewUrl()", options, previewKeys);
    try {
      const wire = answers.previewToken(
        await this.#core.api.POST(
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
        ),
      );
      return {
        url: wire.url,
        expiresAt: wire.expires_at === undefined
          ? null
          : new Date(wire.expires_at),
      };
    } catch (error) {
      if (isBeyondError(error, "bad_input") && options.port !== undefined) {
        throw await this.#unpublished(error, options.port, options.signal);
      }
      if (!isBeyondError(error, "already_public")) throw error;
      await this.read(options.signal);
      const url = this.url(options.port);
      if (url === null) throw error;
      return { url, expiresAt: null };
    }
  }

  /** The API's refusal, or what is published when the port is not. */
  async #unpublished(
    error: BeyondError,
    port: number,
    signal: AbortSignal | undefined,
  ): Promise<BeyondError> {
    await this.read(signal);
    const ports = this.#state.httpPorts;
    if (ports.includes(port)) return error;
    const published = ports.length === 0 ? "none" : ports.join(", ");
    return hinted(
      new BeyondError(
        "bad_input",
        `Port ${port} is not published. Published: ${published}.`,
        {
          status: error.status,
          requestId: error.requestId,
          cause: error.cause,
        },
      ),
      `Publish it with update({ httpPorts: [${
        [...ports, port].join(", ")
      }] }) first.`,
    );
  }

  async execToken(
    options: CallOptions & { expiresAt?: Date | undefined } = {},
  ): Promise<ExecToken> {
    checkOptions("execToken()", options, execTokenKeys);
    if (options.expiresAt !== undefined) {
      checkDate("expiresAt", options.expiresAt);
    }
    return await mintToken(this.#core.http, this.id, (s) => this.#reach(s), {
      expiresAt: options.expiresAt,
      signal: options.signal,
    });
  }

  async revokeExecTokens(options: CallOptions = {}): Promise<void> {
    checkOptions("revokeExecTokens()", options, callKeys);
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
    checkOptions("sshCertificate()", options, sshKeys);
    const wire = answers.sshCert(
      await this.#core.api.POST(
        "/v1/sandboxes/{sandbox_id}/ssh-cert",
        {
          params: { path: this.#path() },
          body: defined({
            public_key: options.publicKey,
            ttl_seconds: options.ttlSeconds,
          }),
          signal: options.signal,
        },
      ),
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
    return sandboxConnections(this.#core, this.id);
  }

  get jobs(): Jobs {
    return this.#jobs ??= jobsOf(this.#guest);
  }

  get files(): Files {
    return this.#files ??= filesOf(this.#guest);
  }

  get engine(): Engine {
    return this.#engine ??= new EngineSandbox(this.#guest.transport);
  }

  exec(
    command: string,
    args?: readonly string[],
    options?: ExecOptions,
  ): Promise<ExecResult> {
    return exec(this.#guest, command, args, options);
  }

  shell(script: string, options?: ExecOptions): Promise<ExecResult> {
    return shell(this.#guest, script, options);
  }

  stream(
    command: string,
    args?: readonly string[],
    options?: Parameters<Sandbox["stream"]>[2],
  ): AsyncIterable<Frame> {
    return stream(this.#guest, command, args, options);
  }

  upload(
    sources: string | readonly string[],
    remoteDir: string,
    options?: CallOptions,
  ): Promise<Transfer> {
    return upload(this.#guest, sources, remoteDir, options);
  }

  download(
    remotePath: string,
    local: string,
    options?: CallOptions,
  ): Promise<Transfer> {
    return download(this.#guest, remotePath, local, options);
  }

  logs(options?: LogsOptions): Logs {
    return liveLogs(this.#guest, options);
  }

  countLogs(options: LogCountOptions): Promise<LogCounts> {
    return countLogs(this.#guest, options);
  }

  logFields(options?: CallOptions): Promise<readonly LogField[]> {
    return logFields(this.#guest, options);
  }

  storedLogs(
    filter?: StoredLogFilter,
  ): Paginated<StoredLogRow, StoredLogPage> {
    return storedLogs(this.#core).search({ sandboxId: this.id }, filter);
  }
}

/** A sandbox this program made, which `await using` deletes. */
export class OwnedSandboxHandle extends SandboxHandle implements OwnedSandbox {
  async [Symbol.asyncDispose](): Promise<void> {
    await this.delete();
  }
}
