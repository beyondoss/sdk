// An agent with `langchain` working in a sandbox. Needs a model in MODEL
// ("provider:name"), with that provider's package and key.
import { Sandbox } from "@beyond.dev/sdk";
import { type AgentTool, agentTools } from "@beyond.dev/sdk/tools";
import { createAgent, tool } from "langchain";

const model = process.env["MODEL"];
if (model === undefined) throw new Error("set MODEL");

await using sandbox = await Sandbox.create();

const all: readonly AgentTool[] = Object.values(agentTools(sandbox));
const agent = createAgent({
  model,
  tools: all.map((each) =>
    tool((input) => each.run(input), {
      name: each.name,
      description: each.description,
      schema: each.inputSchema,
    })
  ),
});

const { messages } = await agent.invoke({
  messages: [{
    role: "user",
    content:
      "Write a Python program that prints the first 10 primes, and run it.",
  }],
});
console.log(messages.at(-1)?.text);
