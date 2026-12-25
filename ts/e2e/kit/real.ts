// What a test does inside a sandbox only to check or prepare something is the
// kit's own tool, not the SDK under test: it is done with the TypeScript SDK.
import { Beyond, type Sandbox } from "@beyond.dev/sdk";
import { isStandIn } from "./python/bridge.ts";

let own: Beyond | undefined;
const found = new WeakMap<Sandbox, Promise<Sandbox>>();

/** The sandbox as a handle of the TypeScript SDK. */
export function real(sandbox: Sandbox): Promise<Sandbox> {
  if (!isStandIn(sandbox)) return Promise.resolve(sandbox);
  let handle = found.get(sandbox);
  if (handle === undefined) {
    handle = (own ??= new Beyond()).sandboxes.connect(sandbox.id);
    found.set(sandbox, handle);
  }
  return handle;
}
