// See what went wrong.
import { isBeyondError, Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();

// A one-off command hands its output back, and can throw when it fails.
try {
  await sandbox.exec(
    "node",
    ["-e", `console.error("no such table"); process.exit(1)`],
    { check: true },
  );
} catch (error) {
  if (!isBeyondError(error, "command_failed")) throw error;
  console.error(error.result.exitCode, error.result.stderr);
}

// A background job's output is logged, and JSON lines can be searched.
const job = await sandbox.jobs.start("node", [
  "-e",
  `console.log("charging");
   console.log(JSON.stringify({ level: "error", message: "card declined" }));
   process.exit(1);`,
]);
await job.wait();

for await (
  const entry of sandbox.logs({
    query: "level:error",
    since: "15m",
    context: 3,
  })
) {
  if (entry.type === "line") console.log(entry.job, entry.line);
  if (entry.type === "exited") {
    console.log(entry.job, "exited with", entry.code);
  }
  if (entry.type === "gap") console.log(entry.job, "output was dropped here");
}

// Was it the machine? Memory use and out-of-memory kills, over the last hour.
const { metrics } = await sandbox.metrics({
  start: new Date(Date.now() - 3_600_000),
  end: new Date(),
  names: ["oom_kills", "memory_used_bytes_max"],
});
for (const metric of metrics) console.log(metric.name, metric.values);
