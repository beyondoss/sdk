/**
 * A terminal is a job started with `pty`, so it survives a dropped viewer:
 * keep `term.cursor` and come back with `sandbox.jobs.resume(cursor)`. Output
 * is one stream, `"pty"`. There is no end-of-file; send `\x04` (Ctrl-D).
 *
 * @example
 * const term = await sandbox.jobs.start("bash", [], { pty: { cols: 80, rows: 24 } });
 * await term.stdin.write("ls\n");
 * await term.resize(120, 40);
 */
export type { PtySize, PtyStartOptions } from "@beyond.dev/execd";
export type { PtyJob } from "./jobs.js";
