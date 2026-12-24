// Give someone a terminal.
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();

const size = () => ({ cols: process.stdout.columns, rows: process.stdout.rows });
const term = await sandbox.jobs.start("bash", [], { pty: size() });

process.stdin.setRawMode(true);
process.stdin.on("data", (keys) => void term.stdin.write(keys));
process.stdout.on("resize", () => void term.resize(size().cols, size().rows));

// If the viewer drops, sandbox.jobs.resume(term.cursor) returns to the same screen.
for await (const chunk of term.output()) process.stdout.write(chunk.data);

process.stdin.setRawMode(false);
process.stdin.pause();
