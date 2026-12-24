// Come back later.
import { Sandbox } from "@beyond.dev/sdk";

// Today: start something and keep the ID.
const first = await Sandbox.create({
  labels: { task: "import" },
  ttlSeconds: 86_400,
});
await first.jobs.start("sh", ["-c", "sleep 5; echo imported 1200 rows"], {
  id: "import",
});

// Later, in another process: the ID is enough. A handle you connect to is
// never deleted for you.
const sandbox = await Sandbox.connect(first.id);
const job = await sandbox.jobs.get("import");
const { stdout, end } = await job.collect(); // waits if it is still running
console.log(end.status, new TextDecoder().decode(stdout));

// Lost the ID? Find it by label.
for await (const found of Sandbox.list({ labels: { task: "import" } })) {
  console.log(found.id, found.state.status, found.expiresAt);
}

await sandbox.delete();
