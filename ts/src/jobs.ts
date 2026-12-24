/**
 * Background jobs are the sandbox engine's, unchanged. A job belongs to the
 * sandbox: it outlives your process, and breaking out of `output()` only stops
 * watching. Output is bytes unless you ask for `encoding: "utf8"`; lost output
 * is counted in `chunk.dropped`, never silent.
 *
 * Limits: 8 MiB of output per job, ended output kept up to 24 hours, and the
 * job list is lost when the sandbox restarts. A job that is running or
 * listening keeps the sandbox awake, and billed.
 *
 * `jobs.list()` shows one scope (`"default"`). Jobs started by another client
 * may be in another: `sandbox.jobs.scope(name)`.
 *
 * Not in the engine yet, though the API has them: a job's `name` and
 * `retainBytes`.
 *
 * @example
 * const server = await sandbox.jobs.start("npm", ["run", "dev"]);
 * for await (const chunk of server.output({ encoding: "utf8" })) {
 *   if (chunk.data.includes("ready")) break;
 * }
 */
export type {
  Chunk,
  Collected,
  CollectOptions,
  Hold,
  Job,
  JobEnd,
  JobInfo,
  Jobs,
  JobStartOptions,
  JobStdin,
  KeepOptions,
  KillOptions,
  Notify,
  OutputOptions,
  SignalName,
  Survivor,
  WaitOptions as JobWaitOptions,
} from "@beyond.dev/execd";
