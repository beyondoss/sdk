// Real network failures: a proxy between the SDK and the real API that only
// passes, cuts or redirects. It never answers for the API.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { setting } from "./env.ts";

export interface Listening extends AsyncDisposable {
  readonly url: string;
}

export async function listen(server: Server): Promise<Listening> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  return {
    url: `http://127.0.0.1:${address.port}`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  request.setEncoding("base64");
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.from(String(chunk), "base64"));
  }
  return Buffer.concat(chunks);
}

export interface Request {
  readonly method: string;
  readonly path: string;
  readonly key: string;
  readonly body: string;
}

/**
 * What becomes of a request: passed on; carried out and its reply thrown away
 * with the connection; or cut before the API hears of it.
 */
export type Fate = "pass" | "lose-reply" | "cut";

/** The first POST to a path matching `path` is carried out, its reply lost. */
export function loseFirstReply(path: RegExp): (request: Request) => Fate {
  let lost = false;
  return (request) => {
    if (lost || request.method !== "POST" || !path.test(request.path)) {
      return "pass";
    }
    lost = true;
    return "lose-reply";
  };
}

/** The connection goes down for good once a POST matching `path` answered. */
export function downAfter(path: RegExp): (request: Request) => Fate {
  let down = false;
  return (request) => {
    if (down) return "cut";
    down = request.method === "POST" && path.test(request.path);
    return "pass";
  };
}

/** A proxy to the real API. `seen` holds every request, in order. */
export async function proxy(
  fate: (request: Request) => Fate,
): Promise<Listening & { readonly seen: readonly Request[] }> {
  const seen: Request[] = [];
  const server = await listen(createServer((request, response) => {
    void (async () => {
      const body = await bodyOf(request);
      const headers = new Headers();
      for (const name of ["x-api-key", "content-type", "idempotency-key"]) {
        const value = request.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      const asked: Request = {
        method: request.method ?? "GET",
        path: request.url ?? "/",
        key: headers.get("idempotency-key") ?? "",
        body: body.toString("base64"),
      };
      seen.push(asked);
      const become = fate(asked);
      if (become === "cut") {
        request.socket.destroy();
        return;
      }
      const upstream = await fetch(setting("BEYOND_BASE_URL") + asked.path, {
        method: asked.method,
        headers,
        body: body.length === 0 ? null : body,
      });
      const reply = Buffer.from(await upstream.arrayBuffer());
      if (become === "lose-reply") {
        assert.ok(upstream.ok, `the real call failed: ${upstream.status}`);
        request.socket.destroy();
        return;
      }
      response.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") ?? "",
        "x-request-id": upstream.headers.get("x-request-id") ?? "",
      });
      response.end(reply);
    })().catch(() => request.socket.destroy());
  }));
  return { ...server, seen };
}

/** A `fetch` that holds the completed reply to a matching GET for `ms`. */
export function slowReply(path: RegExp, ms: number): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    if (init?.method !== "GET" || !path.test(url.pathname)) return response;
    // Read before waiting: the request's time limit must not cut the body.
    const body = await response.text();
    await sleep(ms);
    return new Response(body, response);
  };
}

/**
 * A `fetch` whose reply to a POST matching `path` does not arrive for `ms`: the
 * API has carried it out, and aborting while waiting loses the answer.
 */
export function holdReply(path: RegExp, ms: number): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    if (init?.method === "POST" && path.test(url.pathname)) {
      await sleep(ms, undefined, { signal: init.signal ?? undefined });
    }
    return response;
  };
}

/**
 * A `fetch` whose answers to reads of `path` do not arrive for `ms`, once
 * `armed` says so: what was asked for is answered, the wait for it is not.
 */
export function holdReads(
  path: RegExp,
  ms: number,
  armed: () => boolean = () => true,
): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    if (method === "GET" && path.test(url.pathname) && armed()) {
      await sleep(ms, undefined, { signal: init?.signal ?? undefined });
    }
    return response;
  };
}

/**
 * A `fetch` that answers 502 to every GET for `ms` from the first one after a
 * change was accepted (a POST or PATCH answered). `served` counts them.
 */
export function readsDown(
  ms: number,
): { readonly fetch: typeof fetch; readonly served: () => number } {
  let changed = false;
  let until: number | undefined;
  let served = 0;
  return {
    served: () => served,
    fetch: async (input, init) => {
      if (changed && init?.method === "GET") {
        until ??= Date.now() + ms;
        if (Date.now() < until) {
          served++;
          return new Response("bad gateway", { status: 502 });
        }
      }
      const response = await fetch(input, init);
      changed ||= init?.method !== "GET" && response.ok;
      return response;
    },
  };
}
