# Using `@beyond.dev/sdk`

The short version, for a person or an agent writing code against this package.
Every method, with an example, is in [llms.txt](llms.txt); the full types are in
`dist/index.d.mts`. Server-side Node 22.14 or later, with `BEYOND_API_KEY` set.

## One sandbox, start to finish

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create(); // deleted when the block ends

await sandbox.files.write("/workspace/main.py", "print(6 * 7)\n");
const { exitCode, stdout } = await sandbox.exec("python3", [
  "/workspace/main.py",
]);
console.log(exitCode, stdout); // 0 42

const server = await sandbox.jobs.start("python3", [
  "-u",
  "-m",
  "http.server",
  "8080",
]);
await server.waitForOutput("Serving HTTP", { timeoutMs: 30_000 });
```

## Rules that catch people out

- A command that exits non-zero is a result. Pass `check: true` to throw.
- `exec` stops what a command leaves in the background. Use `jobs.start`.
- `exec(program, args)` parses nothing, so untrusted text is safe in `args`.
  `shell(line)` is `sh -c`: never build that line from untrusted text.
- A sandbox is deleted at its `expiresAt`: set it with `ttlSeconds`.
- `connect` and `list` never wake, resume or delete anything.
- No method for it? `beyond.api.GET("/v1/apps")` calls any API operation, typed.
- Every failure is a `BeyondError`: read `code` and `hint`. `outcome_unknown`
  means check before repeating.

## Give a model a sandbox

```ts
import { agentTools } from "@beyond.dev/sdk/tools";

const tools = agentTools(sandbox);
const answer = await tools.exec.run({ command: "uname -a" });
if ("error" in answer) console.log(answer.error.kind, answer.error.detail);
else console.log(answer.stdout);
```

The tools are `exec`, `read_file`, `write_file`, `edit_file`, `list_dir` and
`search`. Each has a `name`, a `description`, an `inputSchema` (JSON Schema) and
`run(input)`, so any library that takes a function tool takes them.
[Examples for three agent libraries](https://github.com/beyondoss/sdk/tree/main/ts/examples/agents).

- A mistake by the model, or a failure in the sandbox, comes back as
  `{ error: { kind, detail } }` for it to read. Only your own `signal` and a
  bug throw.
- Output is bounded: a long `exec` stream keeps its start and end and says so,
  `read_file` pages, and lists and searches say `truncated`.
- A tool call has 120 seconds unless you pass `timeoutMs`. A model can only
  shorten it for a command.
- `readOnly: true` leaves `read_file`, `list_dir` and `search`. `folder` holds
  the file tools inside one folder and removes `exec`, because a command goes
  where it likes.
- The model sees what the sandbox holds: files, output and settings
  (`secret: false`). It gets no API key and no command token, and a secret is a
  placeholder. See [the security limits](SECURITY-LIMITS.md).

### If your agent speaks MCP

[Beyond's sandbox MCP server](https://github.com/beyondoss/ai/tree/main/crates/sandbox-mcp)
needs no code and has more tools, such as background jobs and their logs. Give it
one sandbox:

```ts
await sandbox.exec("true"); // its command address now answers
const { token, execUrl } = await sandbox.execToken(); // root
const env = {
  SANDBOX_URL: execUrl,
  SANDBOX_TOKEN: token.reveal(),
  SANDBOX_TRAFFIC_TOKEN: sandbox.trafficAccessToken?.reveal() ?? "",
};
// Start `sandbox-mcp` with these variables. Do not log or store them.
```

That process then holds a token that runs anything in the sandbox as root. Use
`agentTools` instead when you want the limits above.
