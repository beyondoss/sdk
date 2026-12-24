// See what went wrong.
import { isBeyondError, Sandbox } from "@beyond.dev/sdk";

const [, , id = ""] = process.argv;
const sandbox = await Sandbox.connect(id);

// A one-off command hands its output back, and can throw when it fails.
try {
  await sandbox.exec("npm", ["test"], { cwd: "/workspace/app", check: true });
} catch (error) {
  if (!isBeyondError(error, "command_failed")) throw error;
  console.error(error.result.exitCode, error.result.stderr);
}

// Background jobs are logged: errors from the last quarter hour, with context.
for await (const entry of sandbox.logs({ query: "level:error", since: "15m", context: 3 })) {
  if (entry.type === "line") console.log(entry.job, entry.line);
  if (entry.type === "exited") console.log(entry.job, "exited with", entry.code);
  if (entry.type === "gap") console.log(entry.job, "output was dropped here");
}

// Was it the machine? Out-of-memory kills over the last hour.
const metrics = await sandbox.metrics({
  start: new Date(Date.now() - 3_600_000),
  end: new Date(),
  names: ["oom_kills", "memory_used_bytes_max"],
});
for (const metric of metrics.metrics) console.log(metric.name, metric.values);
