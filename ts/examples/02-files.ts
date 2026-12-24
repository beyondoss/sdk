// Read, write, search and copy files.
import { Sandbox } from "@beyond.dev/sdk";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A folder on your machine to copy in.
const local = await mkdtemp(join(tmpdir(), "site-"));
await writeFile(join(local, "index.html"), "<h1>TODO: a title</h1>\n");

await using sandbox = await Sandbox.create();
const { files } = sandbox;

// Missing folders are created.
await files.write("/workspace/app/config.json", JSON.stringify({ port: 3000 }));
const text = await files.read("/workspace/app/config.json"); // string
const bytes = await files.readBytes("/workspace/app/config.json"); // Uint8Array
console.log(text, bytes.length);

// Don't overwrite a change someone made since you looked.
const seen = await files.stat("/workspace/app/config.json", { etag: true });
if (seen !== null) {
  await files.write("/workspace/app/config.json", "{}", {
    ifUnchanged: seen.etag,
  });
}

// Whole folders, in and out.
await sandbox.upload(local, "/workspace/site");

const found = await files.search("TODO", { path: "/workspace", literal: true });
// Each path can be passed straight back to `files.read`.
for (const match of found.matches) {
  console.log(`${match.path}:${match.line} ${match.text}`);
}
if (found.truncated) console.log(`cut off by the ${found.truncatedBy} limit`);

const listing = await files.list("/workspace", { depth: 2 });
console.log(listing.entries.map((entry) => entry.path));

await sandbox.shell("mkdir dist && cp index.html dist/", {
  cwd: "/workspace/site",
  check: true,
});
await sandbox.download("/workspace/site/dist", join(local, "dist"));
await files.delete("/workspace/site", { recursive: true });
