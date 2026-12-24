// Give a model tools that work in a sandbox. Here they are run by hand, as a
// model's tool calls would be.
import { Sandbox } from "@beyond.dev/sdk";
import { agentTools } from "@beyond.dev/sdk/tools";

await using sandbox = await Sandbox.create();

// What a model is told: a name, a description and a JSON schema for each.
const tools = agentTools(sandbox);
for (const each of Object.values(tools)) console.log(each.name);

await tools.write_file.run({
  path: "/workspace/app/main.py",
  content: "print(6 * 7)\n",
});
console.log(
  await tools.exec.run({ command: "python3 /workspace/app/main.py" }),
);
console.log(await tools.search.run({ pattern: "print", path: "/workspace" }));

// Limit what a model can ask for.
const readOnly = agentTools(sandbox, {
  readOnly: true,
  folder: "/workspace/app",
});
console.log(await readOnly.read_file.run({ path: "main.py" }));
console.log(await readOnly.list_dir.run({ path: "." }));
// A mistake is an answer the model can correct from.
console.log(await readOnly.read_file.run({ path: "/etc/passwd" }));
