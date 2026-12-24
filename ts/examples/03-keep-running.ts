// Keep a server or build running.
import { Sandbox } from "@beyond.dev/sdk";

const sandbox = await Sandbox.create({ ttlSeconds: 3600 });
const cwd = "/workspace/app";

// A small app, so there is something to build and serve.
await sandbox.files.write(
  `${cwd}/package.json`,
  JSON.stringify({
    scripts: { build: "node --check server.js", start: "node server.js" },
  }),
);
await sandbox.files.write(
  `${cwd}/server.js`,
  `require("node:http")
  .createServer((_, response) => response.end("ok"))
  .listen(8080, () => console.log("listening"));`,
);

// A build you wait for. It carries on if your connection drops.
const build = await sandbox.jobs.start("npm", ["run", "build"], { cwd });
for await (const chunk of build.output({ encoding: "utf8" })) {
  process.stdout.write(chunk.data);
}
// Throws command_failed, with the end of the output, if the build fails.
await build.wait({ check: true });

// A server you leave running. This throws if it exits before it is up.
const server = await sandbox.jobs.start("npm", ["run", "start"], { cwd });
await server.waitForOutput("listening", { timeoutMs: 30_000 });

// Come back to it from anywhere with these.
console.log(sandbox.id, server.cursor);
