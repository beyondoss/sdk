// Run untrusted or generated code.
import { Sandbox } from "@beyond.dev/sdk"; // reads BEYOND_API_KEY

const generated = `print(sum(range(10)))`;

// No network access, and the sandbox is deleted when this file ends.
await using sandbox = await Sandbox.create({ outbound: { mode: "deny_all" } });

await sandbox.files.write("/tmp/main.py", generated);
const result = await sandbox.exec("python3", ["/tmp/main.py"], {
  timeoutMs: 30_000,
});

console.log(result.exitCode); // 0, and a failing program would not throw
console.log(result.stdout); // "45\n"

// A pipeline needs a shell. Keep untrusted text out of it.
await sandbox.shell("python3 /tmp/main.py | wc -c");
