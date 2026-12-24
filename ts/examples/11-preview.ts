// Show a running app.
import { Sandbox } from "@beyond.dev/sdk";

const sandbox = await Sandbox.create({ httpPorts: [3000], ttlSeconds: 3600 });
await sandbox.files.write("/workspace/site/index.html", "<h1>Hello</h1>");

// -u: unbuffered, so the line we wait for is printed at once.
const server = await sandbox.jobs.start("python3", [
  "-u",
  "-m",
  "http.server",
  "3000",
  "--directory",
  "/workspace/site",
]);
await server.waitForOutput("Serving HTTP", { timeoutMs: 30_000 });

// A link to open in a browser. It works until the sandbox expires, in an hour.
const { url, expiresAt } = await sandbox.previewUrl({ port: 3000 });
console.log(url, expiresAt);
