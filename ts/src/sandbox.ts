import type { Frame, Sandbox as Engine } from "@beyond.dev/execd";
import { beyond } from "./client.js";
import type {
  CallOptions,
  Labels,
  PageOptions,
  Paginated,
  Redacted,
  WaitingOptions,
} from "./common.js";
import type { EnvVars, SandboxEnv } from "./env.js";
import type { ExecOptions, ExecResult } from "./exec.js";
import type { Files, Transfer } from "./files.js";
import type { ForkOptions, Forks } from "./forks.js";
import type { Jobs } from "./jobs.js";
import type {
  LogCountOptions,
  LogCounts,
  LogField,
  Logs,
  LogsOptions,
  StoredLogFilter,
  StoredLogPage,
  StoredLogRow,
} from "./logs.js";
import type {
  Outbound,
  OutboundState,
  PreviewLink,
  PreviewOptions,
  SandboxConnections,
} from "./network.js";
import type { ReadySnapshot, SnapshotOptions } from "./snapshots.js";
import type {
  Metrics,
  MetricsOptions,
  StatusEvent,
  StatusEventsOptions,
} from "./usage.js";

/**
 * A repository cloned from GitHub, Cursor Origin or code.storage before `create` returns.
 *
 * @example
 * await Sandbox.create({ repo: { url: "https://github.com/acme/app", ref: "v2" } });
 */
export interface RepoSpec {
  /** `https://<host>/<owner>/<name>`. */
  url: string;
  /** Branch, tag or full commit sha. */
  ref?: string | undefined;
  /** Default `/workspace/<name>`. */
  path?: string | undefined;
  /** Needed when two connections can reach it (`repo_connection_ambiguous`). */
  connectionId?: string | undefined;
}

/**
 * What the sandbox starts from: at most one.
 *
 * @example
 * await Sandbox.create({ template: "checkout-api:prod" });
 */
export type SandboxSourceOptions =
  | {
    snapshotId?: undefined;
    template?: undefined;
    repo?: RepoSpec | undefined;
  }
  | {
    snapshotId: string | undefined;
    template?: undefined;
    repo?: undefined;
  }
  /** `name` is the newest ready build, `name:tag` the tagged one. */
  | {
    template: string | undefined;
    snapshotId?: undefined;
    repo?: undefined;
  };

/**
 * A volume to mount: by `name`, which makes the app's volume of that name if
 * there is none, or by `volumeId`, which never makes one. Exactly one of them.
 *
 * `path` is absolute, not `/` and not under /proc, /sys, /dev or /run. No two
 * volumes go at one path, or one inside another.
 *
 * @example
 * await Sandbox.create({ volumes: [{ name: "workspace", path: "/workspace" }] });
 */
export type VolumeMount =
  & { path: string }
  & (
    | { name: string; volumeId?: never }
    | { volumeId: string; name?: never }
  );

/**
 * A volume a sandbox mounts.
 *
 * @example
 * for (const v of sandbox.state.volumes ?? []) console.log(v.path, v.volumeId);
 */
export interface SandboxVolume {
  readonly volumeId: string;
  /** `null`: a copy that nobody has named. It is deleted with the sandbox. */
  readonly name: string | null;
  readonly path: string;
}

/**
 * Options of `Sandbox.create()`. Everything is optional.
 *
 * @example
 * await Sandbox.create({ memoryMb: 2048, ttlSeconds: 3600, labels: { run: "nightly" } });
 */
export type CreateSandboxOptions =
  & WaitingOptions
  & SandboxSourceOptions
  & (
    | {
      /**
       * Require these AWS or Google Cloud connections before create returns.
       * Uses the same startup deadline. A failed installation removes a new
       * sandbox unless you supplied an idempotencyKey, which may be a replay.
       * Put a private Git connection in repo.connectionId.
       */
      connectionIds?: readonly string[] | undefined;
      connections?: never;
    }
    | {
      /** Workspace names of required AWS or Google Cloud connections.
       * Resolved together on the server. A retry keeps the accepted IDs.
       * Pass connectionIds instead if a deleted name must never be reused.
       */
      connections: readonly string[];
      connectionIds?: never;
    }
  )
  & {
    /** Lower-case letters, digits and dashes. Generated when omitted. */
    name?: string | undefined;
    /** The project. Default: your default project. */
    appId?: string | undefined;
    /**
     * Where it runs, for good. Left out, the API picks: see `state.region`.
     * A snapshot, template or volume of another region is refused.
     */
    region?: string | undefined;
    labels?: Labels | undefined;
    /** A limit billed on use, not a reservation. */
    vcpus?: number | undefined;
    /**
     * A limit billed on use, not a reservation. Disk size can't be set.
     */
    memoryMb?: number | undefined;
    envVars?: EnvVars | undefined;
    /** The first serves `sandbox.url()`. `[]` publishes none. Left out, see
     * `sandbox.httpPorts`. */
    httpPorts?: readonly number[] | undefined;
    /**
     * Deleted after this long, even while busy or paused. `null`: no
     * deadline. Left out, the API sets one: see `sandbox.expiresAt`.
     */
    ttlSeconds?: number | null | undefined;
    /** Deleted after this long idle. Default off. */
    idleTtlSeconds?: number | null | undefined;
    /** Reach the other sandboxes of the project. Default false. */
    privateNetworking?: boolean | undefined;
    /** Open the ports to anyone. Default false. */
    publicTraffic?: boolean | undefined;
    outbound?: Outbound | undefined;
    /**
     * Volumes outlive the sandbox. One that another sandbox has
     * throws `volume_in_use`; one whose sandbox is being deleted is waited for.
     * With `snapshotId` or `template`, yours takes the place of the snapshot's
     * at the same path, and the sandbox starts from the snapshot's files, not
     * its memory.
     */
    volumes?: readonly VolumeMount[] | undefined;
    /**
     * Makes `create` safe to repeat: the same key and options give the same
     * sandbox. With `envVars` that holds only on the same client: they are
     * encrypted anew by each one, and the API then throws
     * `idempotency_conflict`.
     */
    idempotencyKey?: string | undefined;
  };

/**
 * Which sandboxes to list.
 *
 * @example
 * Sandbox.list({ status: ["paused"], order: "oldest" });
 */
export interface ListSandboxesFilter extends PageOptions {
  labels?: Labels | undefined;
  appId?: string | undefined;
  snapshotId?: string | undefined;
  /** The sandbox that has this volume, until its delete has finished. */
  volumeId?: string | undefined;
  /** Exactly this name. */
  name?: string | undefined;
  /** The start of a name, in any case, or a whole ID. */
  search?: string | undefined;
  status?: readonly Exclude<SandboxStatus, "unknown">[] | undefined;
  order?: "newest" | "oldest" | undefined;
}

/**
 * A change to a sandbox that runs after it is accepted.
 *
 * @example
 * if (sandbox.state.pendingAction === "pause") await sandbox.refresh();
 */
export type LifecycleOperation =
  | "pause"
  | "resume"
  | "restart"
  | "resize"
  | "delete"
  | "stop"
  | "outbound_push"
  | "unknown";

/**
 * A change the API accepted and the sandbox then refused or never did.
 *
 * @example
 * console.log(sandbox.state.lastFailure?.message);
 */
export interface LastFailure {
  readonly operation: LifecycleOperation;
  readonly message: string;
  readonly at: Date;
}

/**
 * Why Beyond paused a sandbox. `unknown` is a reason newer than this SDK:
 * `message` still explains it.
 *
 * @example
 * const why: PauseReason | undefined = sandbox.state.pauseReason;
 * if (why?.code === "spending_limit") console.log(why.message);
 */
export interface PauseReason {
  readonly code:
    | "spending_limit"
    | "workspace_hold"
    | "bad_address"
    | "mining"
    | "unknown";
  /** What happened and what to do. */
  readonly message: string;
}

/**
 * The abuse case that holds a sandbox. Nothing starts it until the case is
 * closed.
 *
 * @example
 * const held = sandbox.state.abuseCase;
 * if (held?.resumable) await sandbox.resume({ acknowledgeCase: held.id });
 */
export interface AbuseCase {
  readonly id: string;
  /** What saw it, such as `crypto_miner`. */
  readonly feed: string;
  /** Whether you may resume it yourself. `false`: only Beyond's staff can. */
  readonly resumable: boolean;
}

interface SandboxFacts {
  readonly appId: string;
  readonly tenantId: string;
  readonly createdAt: Date;
  /** `null`: no deadline. */
  readonly expiresAt: Date | null;
  readonly labels: Labels;
  readonly vcpus: number | undefined;
  readonly memoryMb: number | undefined;
  readonly httpPorts: readonly number[];
  /** `null`: never deleted for being idle. */
  readonly idleTtlSeconds: number | null;
  readonly privateNetworking: boolean;
  readonly publicTraffic: boolean;
  readonly outbound: OutboundState | undefined;
  /** Its files, snapshots, forks and volumes are there too. It never moves. */
  readonly region: string;
  /**
   * The volumes it mounts. `undefined` when this read did not say, as on a
   * handle from `list`: `refresh()` reads them.
   */
  readonly volumes: readonly SandboxVolume[] | undefined;
  readonly repo: (RepoSpec & { readonly connectionId: string }) | undefined;
  /** `restored: "filesystem"` means memory was not brought back. */
  readonly source: {
    readonly snapshotId: string;
    readonly restored: "memory" | "filesystem" | undefined;
  } | undefined;
  /** Changes on every change to the sandbox. Pass as `ifVersion`. */
  readonly version: number;
  /** A size change waits for a restart. */
  readonly needsRestart: boolean;
  /** A change still in flight. */
  readonly pendingAction: LifecycleOperation | undefined;
  /** A change that got no answer. It may still happen. */
  readonly actionTimedOut: boolean;
  readonly lastFailure: LastFailure | undefined;
  /** `undefined` unless Beyond paused it: a `pause()` of yours has no reason. */
  readonly pauseReason: PauseReason | undefined;
  /** `undefined` unless an abuse case holds it. */
  readonly abuseCase: AbuseCase | undefined;
}

/**
 * The sandbox as last read.
 *
 * `active` includes a sandbox put to sleep for being idle: the API does not tell
 * the two apart, and the next command wakes it. `inactive` is not
 * that: none of the sandbox's virtual machines is up.
 *
 * `paused` never wakes until `resume()`.
 *
 * @example
 * const state = await sandbox.refresh();
 * if (state.status === "failed") console.log(state.errorMessage);
 */
export type SandboxState =
  & SandboxFacts
  & (
    | {
      readonly status:
        | "starting"
        | "active"
        | "degraded"
        | "inactive"
        | "paused"
        | "stopping"
        | "draining"
        | "deleting"
        | "deleted";
    }
    | { readonly status: "failed"; readonly errorMessage: string }
    /** A status newer than this SDK. */
    | { readonly status: "unknown"; readonly apiStatus: string }
  );

/**
 * A sandbox's status. `unknown` is one newer than this SDK.
 *
 * @example
 * const statuses: SandboxStatus[] = ["active", "inactive"];
 */
export type SandboxStatus = SandboxState["status"];

/**
 * Options of `update` and `delete`.
 *
 * @example
 * await sandbox.update({ vcpus: 2 }, { ifVersion: sandbox.state.version });
 */
export interface UpdateOptions extends CallOptions {
  /** Refuse with `version_conflict` if the sandbox changed since you read it. */
  ifVersion?: number | undefined;
}

/**
 * Options of `pause` and `resume`.
 *
 * @example
 * await sandbox.pause({ ifVersion: sandbox.state.version });
 */
export interface LifecycleOptions extends WaitingOptions {
  /** Refuse with `version_conflict` if the sandbox changed since you read it. */
  ifVersion?: number | undefined;
}

/**
 * Options of `resume`.
 *
 * @example
 * await sandbox.resume({ acknowledgeCase: sandbox.state.abuseCase?.id });
 */
export interface ResumeOptions extends LifecycleOptions {
  /**
   * `state.abuseCase.id`, to close the case that holds the sandbox and resume
   * it. Look at what ran in it first: the same behaviour pauses it again.
   */
  acknowledgeCase?: string | undefined;
}

/**
 * Options of `restart`.
 *
 * @example
 * await sandbox.restart({ idempotencyKey: "deploy-42" });
 */
export interface RestartOptions extends LifecycleOptions {
  /**
   * Repeating a call soon after with the same key does not restart a second
   * time. Much later, it does.
   */
  idempotencyKey?: string | undefined;
}

/**
 * Changes to a sandbox. What you leave out stays.
 *
 * @example
 * const { needsRestart } = await sandbox.update({ memoryMb: 4096 });
 */
export interface SandboxChanges {
  labels?: Readonly<Record<string, string | null>> | undefined;
  vcpus?: number | undefined;
  memoryMb?: number | undefined;
  httpPorts?: readonly number[] | undefined;
  publicTraffic?: boolean | undefined;
  outbound?: Outbound | undefined;
  /** A new deadline, counted from now. `null`: none. */
  ttlSeconds?: number | null | undefined;
  idleTtlSeconds?: number | null | undefined;
}

/**
 * Whether the sandbox has been doing anything.
 *
 * @example
 * const { state, lastActiveAt } = await sandbox.activity();
 */
export interface Activity {
  readonly state: "active" | "idle" | "unknown";
  /** `null`: no activity was recorded. */
  readonly lastActiveAt: Date | null;
  /** When idle deletion could take it. `null`: idle deletion is off. */
  readonly eligibleAt: Date | null;
  /** `null`: nothing was measured yet. */
  readonly observedAt: Date | null;
  /** Seconds since `observedAt`. `null`: nothing to count from. */
  readonly freshnessSeconds: number | null;
  /** A measurement older than this many seconds is too old to go by. */
  readonly staleAfterSeconds: number;
}

/**
 * A root command token for this sandbox. Prints as redacted.
 *
 * @example
 * const { token, execUrl } = await sandbox.execToken();
 */
export interface ExecToken {
  /** Runs commands as root. */
  readonly token: Redacted;
  readonly execUrl: string;
  readonly expiresAt: Date;
}

/**
 * A short-lived certificate for your own SSH key.
 *
 * @example
 * await sandbox.sshCertificate({ publicKey });
 */
export interface SshCertificate {
  readonly certificate: string;
  readonly principal: string;
  readonly validUntil: Date;
}

/**
 * A sandbox. Commands, files, jobs and logs go straight to it, with a token the
 * SDK fetches and renews for you. Once both are known a command is one request.
 * The first one with `env`, a streamed `write`, `upload` and `stream` ask the
 * sandbox one thing more first.
 *
 * A handle from `connect` or `list` cannot be used with `await using`, so
 * leaving a scope never deletes a sandbox you did not create.
 *
 * @example
 * const sandbox = await Sandbox.connect(id);
 * await sandbox.exec("git", ["pull"], { cwd: "/workspace/app", check: true });
 */
export interface Sandbox {
  readonly id: string;
  readonly name: string;
  /** As of the last call that read it. `refresh()` reads again. */
  readonly state: SandboxState;
  /** `state.expiresAt`. Pausing does not stop this clock. */
  readonly expiresAt: Date | null;
  refresh(options?: CallOptions): Promise<SandboxState>;

  /**
   * Run a program with arguments; nothing is parsed by a shell, so untrusted
   * text is safe as an argument. An idle sandbox wakes; a `paused` one
   * throws `paused`.
   *
   * @example
   * await sandbox.exec("ls", ["-la", userPath]);
   */
  exec(
    command: string,
    args?: readonly string[],
    options?: ExecOptions,
  ): Promise<ExecResult>;
  /**
   * Run a shell line (`sh -c`). Never build it from untrusted text.
   *
   * @example
   * await sandbox.shell("ls | wc -l");
   */
  shell(script: string, options?: ExecOptions): Promise<ExecResult>;
  /**
   * A command's output as it arrives. Leaving the loop kills the command.
   *
   * @example
   * for await (const frame of sandbox.stream("make")) {
   *   if (frame.type === "stdout") process.stdout.write(frame.data);
   * }
   */
  stream(
    command: string,
    args?: readonly string[],
    options?: Omit<ExecOptions, "check" | "stdin">,
  ): AsyncIterable<Frame>;

  /** Background jobs, including terminals. See {@link Jobs}. */
  readonly jobs: Jobs;
  readonly files: Files;
  /**
   * Copy a local file, a folder's contents, or a list of files and folders, into
   * `remoteDir`. Files of the same name are replaced; the rest stay. It is all
   * or nothing, unless the error says the upload was being applied.
   */
  upload(
    sources: string | readonly string[],
    remoteDir: string,
    options?: CallOptions,
  ): Promise<Transfer>;
  /**
   * Copy one file, or a folder's contents, out of the sandbox, as `cp` would.
   *
   * A file becomes the file `local`, or goes into `local` under its own name
   * when that is a folder or ends in `/`. A link standing where it lands is
   * replaced, not written through.
   *
   * A folder's contents go into the folder `local`. The sandbox decides what
   * arrives, so give what untrusted code made a folder of its own. An entry that
   * would land outside it is refused. A link that leads out of it is left out,
   * the rest arrives, and the result lists it in `skippedLinks`. A FIFO or a
   * device is refused, and the error names it.
   *
   * A folder not there yet, or a single file, arrives whole or not at all. Into
   * a folder that is there, the files are moved once all have arrived, each
   * whole, and what else it holds stays. What can be refused is refused before
   * anything moves, but a disk failure half way through the move can leave some
   * files moved. There is no cap on its size: `signal` stops it.
   *
   * A missing `remotePath` throws `not_found` and makes nothing here.
   */
  download(
    remotePath: string,
    local: string,
    options?: CallOptions,
  ): Promise<Transfer>;

  /**
   * Output of background jobs, in every scope (the engine alone reads one).
   * Output of `exec` and `shell` is returned to you and is not logged. Reading
   * wakes an idle sandbox. An empty answer means no job wrote anything.
   *
   * @example
   * for await (const e of sandbox.logs({ since: "10m" })) if (e.type === "line") console.log(e.line);
   */
  logs(options?: LogsOptions): Logs;
  /** Counts over the same live logs. */
  countLogs(options: LogCountOptions): Promise<LogCounts>;
  /** The fields your JSON log lines carry, over all the logs kept. */
  logFields(options?: CallOptions): Promise<readonly LogField[]>;
  /** What Beyond keeps of this sandbox's logs. See `StoredLogFilter`. */
  storedLogs(
    filter?: StoredLogFilter,
  ): Paginated<StoredLogRow, StoredLogPage>;
  metrics(options: MetricsOptions): Promise<Metrics>;
  events(options: StatusEventsOptions): Paginated<StatusEvent>;

  readonly env: SandboxEnv;
  readonly connections: SandboxConnections;

  /**
   * A port's URL, or `null` if it isn't published. Private ports need `trafficAccessToken`.
   *
   * @example
   * const response = await fetch(sandbox.url(3000)!, {
   *   headers: {
   *     "Beyond-Traffic-Access-Token": sandbox.trafficAccessToken!.reveal(),
   *   },
   * });
   */
  url(port?: number): string | null;
  /**
   * A link that opens a private port in a browser. The link sets a cookie, so
   * from code use `url()` with `trafficAccessToken` instead: `fetch` drops the
   * cookie and gets a 403.
   *
   * @example
   * const { url, expiresAt } = await sandbox.previewUrl({ port: 3000 });
   */
  previewUrl(options?: PreviewOptions): Promise<PreviewLink>;
  /**
   * Sent as `Beyond-Traffic-Access-Token` to reach a private port from code.
   * It lasts as long as the sandbox and cannot be revoked: if it leaks,
   * delete the sandbox.
   */
  readonly trafficAccessToken: Redacted | null;

  /** Refused, timed out and unfinished changes throw different codes. */
  update(
    changes: SandboxChanges,
    options?: UpdateOptions,
  ): Promise<SandboxState>;
  /**
   * Stop compute, keep memory and disk. Returns once paused. Only `resume()`
   * brings it back.
   *
   * @example
   * await sandbox.pause();
   */
  pause(options?: LifecycleOptions): Promise<void>;
  /**
   * Returns once `active`. If memory could not be saved, the sandbox starts
   * from its files and programs are gone. The API does not say which happened.
   */
  resume(options?: ResumeOptions): Promise<void>;
  /**
   * Running programs are stopped. The job list stays, with how each job ended
   * and its output.
   *
   * It never counts a restart that is already going on as its own, since that
   * one lacks what you changed since it began: it waits for it, then sends its
   * own, all within your one `waitTimeoutMs` and `signal`. `pause` and
   * `resume` do join one already on its way.
   */
  restart(options?: RestartOptions): Promise<void>;
  /** Returns once accepted; cleanup follows. Deleting a gone sandbox is not an error. */
  delete(options?: UpdateOptions): Promise<void>;
  activity(options?: CallOptions): Promise<Activity>;

  /**
   * See {@link ForkOptions}.
   *
   * Aborting your own `signal` deletes every child this call made, then throws
   * the signal's reason, waiting and warning as `create` does (see
   * {@link Sandboxes.create}). The platform deletes the fork's own snapshot
   * once its last child is gone. Running out of `waitTimeoutMs` keeps the
   * children and names them.
   *
   * @example
   * await using copies = await sandbox.fork({ signal: AbortSignal.timeout(30_000) });
   */
  fork(options?: ForkOptions): Promise<Forks>;
  /** Returns once the snapshot is ready. */
  snapshot(options?: SnapshotOptions): Promise<ReadySnapshot>;

  /**
   * The sandbox engine underneath (`@beyond.dev/execd`), already authorised.
   * Your own helpers can use `engine.transport` just as ours do. This is the
   * raw engine: what it throws is its own `SandboxError`, not `BeyondError`.
   *
   * @example
   * const fields = await sandbox.engine.logFields();
   */
  readonly engine: Engine;

  /** A command token for another program, until its `expiresAt`. */
  execToken(
    options?: CallOptions & { expiresAt?: Date | undefined },
  ): Promise<ExecToken>;
  /**
   * Cancel every command token. Takes a moment; preview links are not cancelled.
   *
   * @example
   * await sandbox.revokeExecTokens();
   */
  revokeExecTokens(options?: CallOptions): Promise<void>;
  sshCertificate(
    options: CallOptions & {
      publicKey: string;
      ttlSeconds?: number | undefined;
    },
  ): Promise<SshCertificate>;
}

/**
 * A sandbox this program created. `await using` deletes it, even after an error.
 *
 * @example
 * await using sandbox: OwnedSandbox = await Sandbox.create();
 */
export interface OwnedSandbox extends Sandbox, AsyncDisposable {}

/**
 * Create, find and list sandboxes.
 *
 * @example
 * const sandbox = await new Beyond({ apiKey }).sandboxes.create();
 */
export interface Sandboxes {
  /**
   * Returns once the sandbox is `active`. A failed start throws
   * `start_failed` with the reason. No arguments needed.
   *
   * Aborting your own `signal` (an `AbortSignal.timeout` too) deletes the
   * sandbox this call made, then throws the signal's reason. A request already
   * on its way is heard out first, and asked for again by its idempotency key
   * if the answer is lost. The promise rejects once the deletion is accepted,
   * or 10 seconds after the abort at the latest; await it before exiting. What
   * could not be deleted, or is still unknown by then, is reported as a process
   * warning named `BeyondCleanupWarning`. If the deadline runs out during required
   * connection installation, the SDK tries to remove a new sandbox. Other
   * timeouts keep the sandbox. The SDK preserves work found by a replay. The API's
   * clock is read to the second: one of this call's own second that had
   * already started when the API answered is kept too, and the warning names
   * it.
   *
   * @example
   * await using sandbox = await Sandbox.create();
   */
  create(options?: CreateSandboxOptions): Promise<OwnedSandbox>;
  /**
   * A sandbox by ID. Waits if it is still starting. Never wakes or resumes it.
   *
   * @example
   * const sandbox = await Sandbox.connect(id);
   */
  connect(id: string, options?: WaitingOptions): Promise<Sandbox>;
  /**
   * @example
   * for await (const s of Sandbox.list({ labels: { run: "nightly" } })) await s.delete();
   */
  list(filter?: ListSandboxesFilter): Paginated<Sandbox>;
}

/** See {@link Sandboxes}. Uses `BEYOND_API_KEY`; use `new Beyond()` to set anything else. */
export const Sandbox: Sandboxes = Object.freeze(
  {
    create: async (options) => await beyond.sandboxes.create(options),
    connect: async (id, options) => await beyond.sandboxes.connect(id, options),
    list: (filter) => beyond.sandboxes.list(filter),
  } satisfies Sandboxes,
);
