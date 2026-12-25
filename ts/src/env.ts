import type { CallOptions, PageOptions, Paginated } from "./common.js";

/**
 * A plain setting: the program reads the value. A change applies at the next
 * start. It may reference `${{ self.KEY }}`, `${{ services.NAME.KEY }}` or
 * `${{ groups.NAME.KEY }}`; write `$${{` for the text itself.
 *
 * @example
 * const port: SettingVar = { value: "8080", secret: false };
 */
export interface SettingVar {
  value: string;
  secret: false;
  /** Send a value that looks like a key as a setting anyway. */
  allowKeyShaped?: boolean | undefined;
  allowedHosts?: never;
  inUrl?: never;
  from?: never;
}

/**
 * A secret: the default. The sandbox sees a placeholder; the real value is put
 * into HTTPS request headers to `allowedHosts` only. A program that computes
 * with a key, such as signing, needs a setting instead.
 * An answer that repeats the value shows the placeholder.
 *
 * @example
 * const key: SecretVar = { value: stripeKey, allowedHosts: ["api.stripe.com"] };
 */
export interface SecretVar {
  value: string;
  /** Each a `host`, `host:port`, `*.suffix` or `*.suffix:port`. */
  allowedHosts: readonly [string, ...string[]];
  secret?: true | undefined;
  /**
   * Also replace the placeholder in the URL path and query (never the body).
   * The receiving host may log it.
   */
  inUrl?: boolean | undefined;
  from?: never;
}

/**
 * A shared group's variable, taken whole. The group is looked up in the
 * sandbox's project: `appId` of `create`, or the default one.
 *
 * @example
 * const key: SharedVar = { from: "groups.ai.OPENAI_KEY" };
 */
export interface SharedVar {
  from: `groups.${string}.${string}`;
  value?: never;
  secret?: never;
  allowedHosts?: never;
  inUrl?: never;
}

/**
 * One entry of `envVars`. There are no bare strings.
 *
 * @example
 * const port: EnvVar = { value: "8080", secret: false };
 */
export type EnvVar = SecretVar | SettingVar | SharedVar;

/**
 * The one map of settings and secrets. Every value is encrypted on your
 * machine, and can never be read back.
 *
 * @example
 * const envVars: EnvVars = {
 *   STRIPE_KEY: { value: key, allowedHosts: ["api.stripe.com"] },
 *   PORT: { value: "8080", secret: false },
 *   OPENAI_KEY: { from: "groups.ai.OPENAI_KEY" },
 * };
 */
export type EnvVars = Readonly<Record<string, EnvVar>>;

/**
 * One variable of a shared group: a secret or a setting. A group cannot take a
 * variable from another group.
 *
 * @example
 * const region: GroupVar = { value: "west", secret: false };
 */
export type GroupVar = SecretVar | SettingVar;

interface StoredVar {
  /** Exact, even above 2^53. */
  readonly generation: bigint;
  readonly updatedAt?: Date;
  readonly revoked: boolean;
  readonly from?: string;
  readonly refs: readonly string[];
}

/**
 * What is stored for a name. Never the value.
 *
 * @example
 * if (entry.secret) console.log(entry.allowedHosts);
 */
export type EnvEntry =
  | (StoredVar & {
    readonly secret: true;
    readonly allowedHosts: readonly string[];
    readonly inUrl: boolean;
  })
  | (StoredVar & { readonly secret: false });

/**
 * Something the server wants you to know about an accepted change.
 *
 * @example
 * for (const warning of change.warnings) console.warn(warning.message);
 */
export type EnvWarning =
  | {
    readonly code: "in_url_enabled" | "allowed_hosts_widened";
    readonly key: string;
    readonly message: string;
  }
  | {
    readonly code: "unknown";
    readonly apiCode: string;
    readonly key: string;
    readonly message: string;
  };

/**
 * When a change reaches the program.
 *
 * @example
 * if (change.appliesAtRestart.length > 0) await sandbox.restart();
 */
export interface EnvChange {
  /**
   * Secrets the program already had: it uses the new value on its next request
   * (moments later; an idle or paused sandbox, after it wakes).
   */
  readonly appliesNow: readonly string[];
  /** Keys that wait for a restart: settings, and names that are new. */
  readonly appliesAtRestart: readonly string[];
  readonly warnings: readonly EnvWarning[];
}

/**
 * A sandbox's variables, without values.
 *
 * @example
 * const { vars } = await sandbox.env.list();
 */
export interface EnvList {
  readonly vars: Readonly<Record<string, EnvEntry>>;
  readonly warnings: readonly EnvWarning[];
}

/**
 * A sandbox's variables. The SDK works out version numbers; if someone else
 * changed a key first you get `generation_conflict`. A secret can't be re-sent
 * as a setting (`would_expose`): delete it first.
 *
 * @example
 * await sandbox.env.set("STRIPE_KEY", { value: newKey, allowedHosts: ["api.stripe.com"] });
 */
export interface SandboxEnv {
  list(options?: CallOptions): Promise<EnvList>;
  set(
    name: string,
    variable: EnvVar,
    options?: CallOptions,
  ): Promise<EnvChange>;
  /**
   * All or none.
   *
   * @example
   * await sandbox.env.setAll({ PORT: { value: "8080", secret: false } });
   */
  setAll(vars: EnvVars, options?: CallOptions): Promise<EnvChange>;
  /**
   * A missing name is not an error.
   *
   * @example
   * await sandbox.env.delete("STRIPE_KEY");
   */
  delete(name: string, options?: CallOptions): Promise<void>;
}

/**
 * A shared group's name and project.
 *
 * @example
 * const groups = await beyond.envGroups.list();
 */
export interface EnvGroupSummary {
  readonly id: string;
  readonly appId: string;
  readonly name: string;
}

/**
 * A shared group and what it holds, without values.
 *
 * @example
 * const group = await beyond.envGroups.get("ai");
 */
export interface EnvGroup extends EnvGroupSummary {
  readonly vars: Readonly<Record<string, EnvEntry>>;
}

/**
 * Which project's group: `appId`, or the workspace's default project, the one a
 * sandbox lands in when `create` names none.
 *
 * @example
 * await beyond.envGroups.get("ai", { appId });
 */
export interface EnvGroupOptions extends CallOptions {
  appId?: string | undefined;
}

/**
 * Variables shared across a project. Deleting a group that sandboxes use is
 * refused with `conflict`.
 *
 * @example
 * await beyond.envGroups.replace("ai", { OPENAI_KEY: { value: key, allowedHosts: ["api.openai.com"] } });
 */
export interface EnvGroups {
  list(options?: EnvGroupOptions): Promise<readonly EnvGroupSummary[]>;
  get(name: string, options?: EnvGroupOptions): Promise<EnvGroup>;
  /** Create, or replace every variable: names you leave out are removed. */
  replace(
    name: string,
    vars: Readonly<Record<string, GroupVar>>,
    options?: EnvGroupOptions,
  ): Promise<EnvGroup>;
  /**
   * Change these variables and keep the rest.
   *
   * @example
   * await beyond.envGroups.setAll("ai", { PORT: { value: "1", secret: false } });
   */
  setAll(
    name: string,
    vars: Readonly<Record<string, GroupVar>>,
    options?: EnvGroupOptions,
  ): Promise<EnvGroup>;
  /**
   * Change one variable.
   *
   * @example
   * await beyond.envGroups.set("ai", "OPENAI_KEY", {
   *   value: key,
   *   allowedHosts: ["api.openai.com"],
   * });
   */
  set(
    name: string,
    key: string,
    variable: GroupVar,
    options?: EnvGroupOptions,
  ): Promise<void>;
  /**
   * Remove one variable.
   *
   * @example
   * await beyond.envGroups.unset("ai", "OPENAI_KEY");
   */
  unset(name: string, key: string, options?: EnvGroupOptions): Promise<void>;
  /**
   * Delete the group. Refused while a sandbox uses it.
   *
   * @example
   * await beyond.envGroups.delete("ai");
   */
  delete(name: string, options?: EnvGroupOptions): Promise<void>;
}

/**
 * Whose history: exactly one.
 *
 * @example
 * const subject: EnvEventSubject = { groupId };
 */
export type EnvEventSubject =
  | { groupId: string; sandboxId?: never; sessionId?: never }
  | { sandboxId: string; groupId?: never; sessionId?: never }
  | { sessionId: string; groupId?: never; sandboxId?: never };

/**
 * One change to, or use of, a variable.
 *
 * @example
 * if (event.action === "refused") console.log(event.key, event.reason);
 */
export interface EnvEvent {
  readonly id: string;
  readonly at: Date;
  /** `used`: the real value was sent to a host that may have it. */
  readonly action: "set" | "rotate" | "delete" | "refused" | "used" | "unknown";
  readonly key: string;
  readonly actorId?: string;
  readonly host?: string;
  /** Why a use was refused, as the API spells it. */
  readonly reason?: string;
  readonly count?: number;
  /** `false`: a setting, which the program could read. */
  readonly secret?: boolean;
  /** Where the secret could go after this `set` or `rotate`. */
  readonly allowedHosts?: readonly string[];
  /** The variable's generation after the change. */
  readonly generation?: bigint;
  /** When the first of `count` refusals or uses happened. */
  readonly firstAt?: Date;
  /** When the last of `count` refusals or uses happened. */
  readonly lastAt?: Date;
}

/**
 * Who changed or used a variable. Never a value.
 *
 * @example
 * for await (const e of beyond.envEvents.list({ groupId })) console.log(e.action, e.key);
 */
export interface EnvEvents {
  list(
    subject: EnvEventSubject,
    filter?: PageOptions & {
      action?: Exclude<EnvEvent["action"], "unknown"> | undefined;
    },
  ): Paginated<EnvEvent>;
}
