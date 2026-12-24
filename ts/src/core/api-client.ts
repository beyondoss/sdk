// `beyond.api`: every operation, typed from the spec, over the same door.
import type { ApiClient } from "../api.js";
import { BeyondError } from "../errors.js";
import type { Http } from "./http.js";
import { encodeJson, record } from "./json.js";

interface Init {
  readonly params?: {
    readonly path?: unknown;
    readonly query?: unknown;
    readonly header?: unknown;
  };
  readonly body?: unknown;
  readonly signal?: AbortSignal | undefined;
}

export function fillPath(template: string, values: unknown): string {
  const path = record(values);
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const given = path[name];
    const value = typeof given === "string" ? given : "";
    // URL parsing would resolve these to another operation.
    if (value === "" || value === "." || value === "..") {
      throw new BeyondError(
        "bad_input",
        `${name} is missing or not an ID: ${JSON.stringify(value)}.`,
      );
    }
    return encodeURIComponent(value);
  });
}

function queryOf(values: unknown): URLSearchParams {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(record(values))) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== null) query.append(name, String(item));
    }
  }
  return query;
}

function headersOf(values: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record(values))
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, String(value)]),
  );
}

/**
 * The types of each call come from the spec: this is where an answer is taken
 * to be what the spec says.
 */
function method<K extends keyof ApiClient>(http: Http, verb: K): ApiClient[K];
function method(http: Http, verb: string) {
  return async (path: string, init: Init = {}): Promise<unknown> =>
    await http.send({
      method: verb,
      path: fillPath(path, init.params?.path),
      query: queryOf(init.params?.query),
      headers: headersOf(init.params?.header),
      body: init.body === undefined ? undefined : encodeJson(init.body),
      signal: init.signal,
    });
}

export function apiClient(http: Http): ApiClient {
  return Object.freeze({
    GET: method(http, "GET"),
    PUT: method(http, "PUT"),
    POST: method(http, "POST"),
    PATCH: method(http, "PATCH"),
    DELETE: method(http, "DELETE"),
  });
}
