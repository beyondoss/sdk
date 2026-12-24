// Start from a prepared state.
import { Sandbox } from "@beyond.dev/sdk";

// Set up once: install, start the server, save it running.
await using base = await Sandbox.create({
  repo: { url: "https://github.com/acme/app" }, // cloned to /workspace/app
});
await base.exec("npm", ["ci"], { cwd: "/workspace/app", check: true });
await base.snapshot({
  startup: {
    command: "cd /workspace/app && npm start",
    readyCommand: "curl -sf localhost:8080/health",
  },
  template: "acme-app", // a name to start from
  tags: ["prod"],
});

// Each of these has the server already answering.
await using copy = await Sandbox.create({ template: "acme-app:prod" });
await copy.exec("curl", ["-sf", "localhost:8080/health"], { check: true });

// Or branch a live one: three copies, programs and all.
await using attempts = await copy.fork({ count: 3 });
await Promise.all(
  attempts.map((attempt, i) => attempt.exec("./try-idea.sh", [String(i)])),
);
