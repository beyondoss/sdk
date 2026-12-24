// Start from a prepared state.
import { Sandbox } from "@beyond.dev/sdk";

const check = ["-sf", "localhost:8080"];

// Set up once: write the server, start it, and save it running.
await using base = await Sandbox.create();
await base.files.write(
  "/workspace/app/server.js",
  `require("node:http")
  .createServer((_, response) => response.end("ok"))
  .listen(8080);`,
);
const saved = await base.snapshot({
  startup: {
    command: "node /workspace/app/server.js",
    readyCommand: "curl -sf localhost:8080",
  },
  template: "hello-server", // a name to start from
  tags: ["prod"],
});

// This has the server already answering.
await using copy = await Sandbox.create({ template: "hello-server:prod" });
await copy.exec("curl", check, { check: true });

// Or branch a live one: three copies, programs and all.
await using attempts = await copy.fork({ count: 3 });
await Promise.all(
  attempts.map((attempt) => attempt.exec("curl", check, { check: true })),
);

// Snapshots are kept, and billed, until you delete them.
console.log(saved.id);
