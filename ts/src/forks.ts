import type { CallOptions } from "./common.js";
import type { EnvVars } from "./env.js";
import type { OwnedSandbox } from "./sandbox.js";

/**
 * Options of `sandbox.fork()`.
 *
 * `memory` (default): each child carries on where the source is, programs and
 * all, at the same size. The source pauses a few seconds and its open
 * connections drop. `filesystem`: files only, children boot, size can change.
 * Both give each child its own copy of the data volumes.
 *
 * Aborting `signal` deletes the children the call made (`sandbox.fork`).
 *
 * Children keep the source's variables; a key given in `envVars` replaces that
 * one. A program already running in a `memory` child keeps the values it
 * started with; new commands see yours. Of its linked accounts they keep only
 * the one its repository is read through. Each has a deadline of its own,
 * `expiresAt`, set with `ttlSeconds`.
 *
 * @example
 * await using attempts = await sandbox.fork({ count: 3 });
 */
export type ForkOptions =
  & CallOptions
  & {
    /** How many children. Left out, the API decides. */
    count?: number | undefined;
    envVars?: EnvVars | undefined;
    /** Set a string, or remove with `null`. */
    labels?: Readonly<Record<string, string | null>> | undefined;
    ttlSeconds?: number | null | undefined;
    idleTtlSeconds?: number | null | undefined;
    waitTimeoutMs?: number | undefined;
    /**
     * Makes `fork` safe to repeat: the same key and options give the same
     * children. With `envVars` that holds only on the same client: they are
     * encrypted anew by each one, and the API then throws
     * `idempotency_conflict`.
     */
    idempotencyKey?: string | undefined;
  }
  & (
    | { mode?: "memory" | undefined; vcpus?: never; memoryMb?: never }
    | {
      mode: "filesystem";
      vcpus?: number | undefined;
      memoryMb?: number | undefined;
    }
  );

/**
 * The children of a fork, all `active`. `await using` deletes them all. A
 * child that fails to start makes `fork` throw `fork_failed` with the real
 * reason, after deleting the others.
 *
 * @example
 * const [copy] = await sandbox.fork();
 */
export type Forks =
  & readonly [OwnedSandbox, ...OwnedSandbox[]]
  & AsyncDisposable;
