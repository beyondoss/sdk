// Gives the test files the Python stand-ins when they ask for the SDK. The kit
// keeps the TypeScript SDK: it cleans up and looks inside sandboxes with it.
import { registerHooks } from "node:module";

const stand = new URL("./sdk.ts", import.meta.url).href;

export function driveTests(): void {
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === "@beyond.dev/sdk"
          && /\/ts\/e2e\/[^/]+\.test\.ts$/.test(context.parentURL ?? "")
        ? { url: stand, shortCircuit: true }
        : next(specifier, context);
    },
  });
}
