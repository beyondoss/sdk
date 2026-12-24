// Come back later.
import { Sandbox } from "@beyond.dev/sdk";

// Today: start something and remember the ID.
const first = await Sandbox.create({ labels: { task: "import" }, ttlSeconds: 86_400 });
const job = await first.jobs.start("./import.sh", [], { id: "import" });
console.log(first.id, job.id);

// Tomorrow, in another process: find it and pick the job up.
for await (const sandbox of Sandbox.list({ labels: { task: "import" } })) {
  const running = await sandbox.jobs.get("import");
  const { stdout, end } = await running.collect();
  console.log(sandbox.name, end.exitCode, new TextDecoder().decode(stdout));
  await sandbox.delete();
}

// Or go straight to one you know. A handle you connect to is never auto-deleted.
const same = await Sandbox.connect(first.id);
console.log(same.state.status, same.expiresAt);
