// Runs the scenario in a server runtime with a `process` (Node, Bun) and prints
// its steps as the last line.
import { scenario } from "./scenario.ts";

const run = process.env["RUNTIME_RUN"] ?? "by-hand";
try {
  const { Beyond, isBeyondError } = await import("@beyond.dev/sdk");
  const steps = await scenario(new Beyond(), isBeyondError, { "sdk-e2e": run });
  console.log(JSON.stringify({ steps }));
} catch (error) {
  console.log(JSON.stringify({ failed: String(error) }));
}
process.exit(0);
