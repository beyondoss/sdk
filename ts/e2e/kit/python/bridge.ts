// The pipe to `py/e2e/driver.py`: calls go there, and its requests come back to
// the `fetch` of the client that made them. See CONTRIBUTING.md.
import { execFileSync } from "node:child_process";
import { encode } from "./encode.ts";
import { DRIVER, environment, next, PYTHON, send, start } from "./process.ts";
import { watched } from "./relay.ts";
import { errorFrom } from "./standin.ts";

export { close } from "./process.ts";
export { throughPython } from "./relay.ts";
export { isStandIn, path } from "./standin.ts";

/** The run's own: a test that changes it has its client checked. */
const baseUrl = process.env["BEYOND_BASE_URL"];

/** `new Beyond(options)`. One with no `fetch` is checked now, as TypeScript is. */
export function client(options: object): string {
  const ref = `c${next()}`;
  const { fetch: watch, apiKey, ...rest }: Record<string, unknown> = {
    ...options,
  };
  const ownKey = apiKey === process.env["BEYOND_API_KEY"] ? undefined : apiKey;
  const given = encode({ ...rest, apiKey: ownKey });
  if (typeof watch === "function") watched(ref, watch);
  // TypeScript refuses a bad option from the constructor, so it is asked now.
  if (
    Object.values(rest).some((value) => value !== undefined)
    || ownKey !== undefined
    || process.env["BEYOND_BASE_URL"] !== baseUrl
  ) {
    const refused = execFileSync(
      PYTHON,
      [DRIVER, "check", JSON.stringify(given)],
      { encoding: "utf8" },
    );
    if (refused !== "") throw errorFrom(JSON.parse(refused));
  }
  start();
  const env = environment();
  const relays = watch !== undefined;
  send({ t: "client", client: ref, options: given, relay: relays, env });
  return ref;
}
