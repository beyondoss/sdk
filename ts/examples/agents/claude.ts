// An agent with `@anthropic-ai/claude-agent-sdk` working in a sandbox. Its own
// tools run on your machine, so they are turned off. Needs the model key that
// library reads.
import {
  createSdkMcpServer,
  query,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { Sandbox } from "@beyond.dev/sdk";
import { type AgentTool, agentTools } from "@beyond.dev/sdk/tools";
import { z } from "zod";

await using sandbox = await Sandbox.create();

const all: readonly AgentTool[] = Object.values(agentTools(sandbox));
const server = createSdkMcpServer({
  name: "sandbox",
  tools: all.map((each) => {
    const input = z.fromJSONSchema(each.inputSchema);
    if (!(input instanceof z.ZodObject)) throw new Error("not an object");
    return tool(each.name, each.description, input.shape, async (given) => {
      const answer = await each.run(given);
      return {
        content: [{ type: "text", text: JSON.stringify(answer) }],
        isError: "error" in answer,
      };
    });
  }),
});

for await (
  const message of query({
    prompt:
      "Write a Python program that prints the first 10 primes, and run it.",
    options: {
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      mcpServers: { sandbox: server },
      allowedTools: all.map((each) => `mcp__sandbox__${each.name}`),
    },
  })
) {
  if (message.type === "result" && message.subtype === "success") {
    console.log(message.result);
  }
}
