// Keep files between sandboxes.
import { Sandbox, Volume } from "@beyond.dev/sdk";

const name = `demo-${Date.now()}`; // yours would be fixed, like "workspace"
const volumes = [{ name, path: "/workspace" }]; // made if there is none

{
  await using first = await Sandbox.create({ volumes });
  await first.files.write("/workspace/notes", "remember me");
} // the sandbox is deleted here; the volume stays

// Accepted at once: it starts when the first has let go.
await using second = await Sandbox.create({ volumes });
console.log(await second.files.read("/workspace/notes")); // remember me

// A fork gets its own copy, deleted with the fork unless you name it.
{
  await using copies = await second.fork();
  const copy = copies[0].state.volumes?.[0];
  if (copy !== undefined) {
    const kept = await Volume.get(copy.volumeId);
    await kept.update({ name: `${name}-kept` });
  }
}

// Storage is billed until you delete it.
for await (const volume of Volume.list()) {
  console.log(volume.name, volume.sizeBytes, volume.inUse);
}
