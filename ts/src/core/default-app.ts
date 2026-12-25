// The project a sandbox lands in when `create` names none.
import type { ApiClient } from "../api.js";
import { BeyondError, isBeyondError } from "../errors.js";
import { record, text } from "./json.js";

/**
 * The API's own rule: the app named `default`, a name only it may give. It
 * makes that app with the first thing that needs one, and marks it no other way.
 */
const NAME = "default";

/** A missing app is answered 403 `unauthorized`, not 404. */
async function find(api: ApiClient): Promise<string> {
  try {
    const app: unknown = await api.GET("/v1/apps/{app_id}", {
      params: { path: { app_id: NAME } },
    });
    const id = text(record(app)["id"]);
    if (id !== undefined) return id;
    throw new BeyondError("protocol", "The default app's answer has no ID.");
  } catch (error) {
    if (
      !isBeyondError(error, "not_found")
      && !isBeyondError(error, "unauthorized")
    ) throw error;
    throw new BeyondError(
      "not_found",
      "The default project was not found, or this key may not read it. A workspace has one once it has made a sandbox without an appId; or pass appId.",
      { status: error.status, cause: error },
    );
  }
}

/** Looked up once: what is found is kept, a failure is not. */
export function defaultApp(
  api: ApiClient,
): (signal: AbortSignal | undefined) => Promise<string> {
  let found: Promise<string> | undefined;
  return async (signal) => {
    signal?.throwIfAborted();
    if (found === undefined) {
      found = find(api);
      found.catch(() => {
        found = undefined;
      });
    }
    // One caller giving up does not end the lookup the others share.
    return signal === undefined ? await found : await unless(signal, found);
  };
}

async function unless<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  const done = new AbortController();
  const given = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      signal: done.signal,
    });
  });
  try {
    return await Promise.race([work, given]);
  } finally {
    done.abort();
  }
}
