// Stop paying while idle.
import { Sandbox } from "@beyond.dev/sdk";

// Paused time still counts towards the deadline, so choose it.
const sandbox = await Sandbox.create({ ttlSeconds: null, idleTtlSeconds: 7 * 86_400 });

await sandbox.pause(); // compute stops; only resume() brings it back

await sandbox.resume(); // programs carry on where they were, if memory could be saved

// Left alone, a sandbox also sleeps by itself, and any command wakes it.
const state = await sandbox.refresh();
if (state.status === "sleeping") console.log("The next command will wake it.");
