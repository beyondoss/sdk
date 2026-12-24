// Read, write, search and copy files.
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create();
const { files } = sandbox;

// Missing folders are created.
await files.write("/workspace/app/config.json", JSON.stringify({ port: 3000 }));
const text = await files.read("/workspace/app/config.json"); // string
const bytes = await files.readBytes("/workspace/app/config.json"); // Uint8Array
console.log(text, bytes.length);

// Don't overwrite a change someone made since you looked.
const seen = await files.stat("/workspace/app/config.json");
if (seen !== null) {
  await files.write("/workspace/app/config.json", "{}", { ifUnchanged: seen.etag });
}

const found = await files.search("TODO", { path: "/workspace/app", literal: true });
for (const match of found.matches) console.log(`${match.path}:${match.line} ${match.text}`);
if (found.truncated) console.log(`cut off by the ${found.truncatedBy} limit`);

const listing = await files.list("/workspace/app", { depth: 2 });
console.log(listing.entries.map((entry) => entry.path));

// Whole folders, in and out.
await sandbox.upload("./site", "/workspace/site");
await sandbox.download("/workspace/site/dist", "./dist");
await files.delete("/workspace/site", { recursive: true });
