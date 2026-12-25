// What a test file imports as `@beyond.dev/sdk` when it drives Python: the same
// names, with calls that go to `beyond_sdk`. Errors stay TypeScript's class.
import type * as sdk from "@beyond.dev/sdk";
import { client, path } from "./bridge.ts";

export * from "@beyond.dev/sdk";

/** Whatever a test takes a stand-in for. */
type Every =
  & typeof sdk.Beyond
  & sdk.Beyond
  & sdk.Sandboxes
  & sdk.Snapshots
  & sdk.Volumes
  & sdk.Templates
  & sdk.Builds;

/**
 * The one place a stand-in is given the SDK's types: it forwards any name to
 * Python, which refuses those it does not have.
 */
const forwards = (value: object): value is Every => value !== null;

function typed(value: object): Every {
  if (!forwards(value)) throw new TypeError("Not a stand-in.");
  return value;
}

const members = (on: string) =>
  new Proxy({} satisfies object, {
    get: (target, name): unknown =>
      typeof name === "symbol" || name === "then" || name === "toJSON"
        ? Reflect.get(target, name)
        : path(on, [name]),
  });

export const Beyond: typeof sdk.Beyond = typed(
  function Beyond(options: sdk.ClientOptions = {}) {
    return members(client(options));
  },
);
export const beyond: sdk.Beyond = typed(members("default"));
export const Sandbox: sdk.Sandboxes = typed(members("Sandbox"));
export const Snapshot: sdk.Snapshots = typed(members("Snapshot"));
export const Volume: sdk.Volumes = typed(members("Volume"));
export const Template: sdk.Templates = typed(members("Template"));
export const Build: sdk.Builds = typed(members("Build"));
