// Keep a server or build running.
import { Sandbox } from "@beyond.dev/sdk";

const sandbox = await Sandbox.create({ ttlSeconds: 3600 });
const cwd = "/workspace/app";

// A build you wait for. It carries on if your connection drops.
const build = await sandbox.jobs.start("npm", ["run", "build"], { cwd });
for await (const chunk of build.output({ encoding: "utf8" })) process.stdout.write(chunk.data);
const { exitCode } = await build.wait();
if (exitCode !== 0) throw new Error(`build failed with ${exitCode}`);

// A server you leave running.
const server = await sandbox.jobs.start("npm", ["run", "start"], { cwd });
for await (const chunk of server.output({ encoding: "utf8" })) {
  if (chunk.data.includes("listening")) break; // stops watching, not the server
}

// Come back to it from anywhere with this string.
console.log(sandbox.id, server.cursor);
