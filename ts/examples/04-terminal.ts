// Give someone a terminal. Run this from one.
import { Sandbox } from "@beyond.dev/sdk";

const { stdin, stdout } = process;
if (!stdin.isTTY) throw new Error("run this in a terminal");

await using sandbox = await Sandbox.create();

const size = () => ({ cols: stdout.columns, rows: stdout.rows });
const term = await sandbox.jobs.start("bash", [], { pty: size() });

stdin.setRawMode(true);
stdin.on("data", (keys) => void term.stdin.write(keys));
stdout.on("resize", () => void term.resize(size().cols, size().rows));

// Ends when the shell does: type `exit`. If the viewer drops instead,
// sandbox.jobs.resume(term.cursor) returns to the same screen: `terminal` on
// what it gives says that it can be resized.
for await (const chunk of term.output()) stdout.write(chunk.data);

stdin.setRawMode(false);
stdin.pause();
