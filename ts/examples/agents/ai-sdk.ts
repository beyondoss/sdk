// An agent with the `ai` package working in a sandbox.
// Needs a model in MODEL, and its provider's key as `ai` reads it.
import { Sandbox } from "@beyond.dev/sdk";
import { type AgentTool, agentTools } from "@beyond.dev/sdk/tools";
import { generateText, isStepCount, jsonSchema, tool } from "ai";

const model = process.env["MODEL"];
if (model === undefined) throw new Error("set MODEL");

await using sandbox = await Sandbox.create();

const all: readonly AgentTool[] = Object.values(agentTools(sandbox));
const tools = Object.fromEntries(all.map((each) => [
  each.name,
  tool({
    description: each.description,
    inputSchema: jsonSchema(each.inputSchema),
    execute: (input, { abortSignal }) =>
      each.run(input, { signal: abortSignal }),
  }),
]));

const { text } = await generateText({
  model,
  tools,
  stopWhen: isStepCount(20),
  prompt: "Write a Python program that prints the first 10 primes, and run it.",
});
console.log(text);
