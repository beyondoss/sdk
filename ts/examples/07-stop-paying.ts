// Stop paying while idle.
import { Sandbox } from "@beyond.dev/sdk";

// Paused time still counts towards a deadline, so this one has none. It is
// deleted after a week unused, or here, when the program ends.
await using sandbox = await Sandbox.create({
  ttlSeconds: null,
  idleTtlSeconds: 7 * 86_400,
});
await sandbox.shell("echo ready > /tmp/state", { check: true });

await sandbox.pause(); // compute stops; only resume() brings it back
await sandbox.resume();

// Left alone, a sandbox also sleeps by itself, and the next command wakes it.
const { stdout } = await sandbox.exec("cat", ["/tmp/state"]);
console.log(stdout); // "ready\n"
