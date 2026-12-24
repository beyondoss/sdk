// Show a running app.
import { Sandbox } from "@beyond.dev/sdk";

const sandbox = await Sandbox.create({ httpPorts: [3000], ttlSeconds: 3600 });

const server = await sandbox.jobs.start("npx", ["serve", "-l", "3000", "/workspace/site"]);
for await (const chunk of server.output({ encoding: "utf8" })) {
  if (chunk.data.includes("Accepting connections")) break;
}

// A link to open in a browser. It works until the sandbox expires.
const { url, expiresAt } = await sandbox.previewUrl({ port: 3000 });
console.log(url, expiresAt);
