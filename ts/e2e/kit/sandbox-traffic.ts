// What a client sends, and real failures between it and what it talks to. Every
// request is really made; only what comes back is kept from the SDK or changed.
import { setTimeout as sleep } from "node:timers/promises";
import { field } from "./ledger.ts";

export interface Sent {
  readonly method: string;
  readonly url: URL;
  readonly body: string;
  readonly headers: Headers;
}

export interface Recorder {
  readonly fetch: typeof fetch;
  readonly sent: readonly Sent[];
}

function sentOf(input: string | URL | Request, init?: RequestInit): Sent {
  const body = init?.body;
  return {
    method: init?.method ?? "GET",
    url: new URL(input instanceof Request ? input.url : input),
    body: typeof body === "string"
      ? body
      : body instanceof Uint8Array
      ? Buffer.from(body).toString("latin1")
      : "",
    headers: new Headers(init?.headers),
  };
}

/** Keeps every request, and gives `after` each answer to pass on or not. */
export function recording(
  after: (
    sent: Sent,
    response: Response,
  ) => Response | Promise<Response> = (_, response) => response,
): Recorder {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (input, init) => {
      const asked = sentOf(input, init);
      sent.push(asked);
      return await after(asked, await fetch(input, init));
    },
  };
}

/** The request is carried out, and the connection drops before its answer. */
export async function lost(response: Response): Promise<never> {
  assertAnswered(response);
  await response.arrayBuffer();
  throw new TypeError("fetch failed", {
    cause: Object.assign(new Error("other side closed"), {
      code: "UND_ERR_SOCKET",
    }),
  });
}

function assertAnswered(response: Response): void {
  if (!response.ok) {
    throw new Error(`the real call failed: ${response.status}`);
  }
}

/** The answer is real and cut after `bytes` of its body. */
export function cut(response: Response, bytes: number): Response {
  assertAnswered(response);
  const reader = bytesOf(response);
  let passed = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await reader?.read();
        const chunk = next?.value;
        if (chunk === undefined) {
          controller.close();
          return;
        }
        const room = bytes - passed;
        passed += chunk.length;
        if (chunk.length <= room) {
          controller.enqueue(chunk);
          return;
        }
        if (room > 0) controller.enqueue(chunk.subarray(0, room));
        await reader?.cancel();
        // After what was let through has been read.
        await sleep(50);
        controller.error(new TypeError("terminated"));
      },
      async cancel() {
        await reader?.cancel();
      },
    }),
    response,
  );
}

/** A real JSON answer with some of its fields changed. */
export async function changed(
  response: Response,
  change: (answer: unknown) => object,
): Promise<Response> {
  const answer: unknown = await response.json();
  const headers = new Headers();
  for (const name of ["content-type", "date", "x-request-id"]) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Response(
    JSON.stringify(
      typeof answer === "object" && answer !== null
        ? { ...answer, ...change(answer) }
        : answer,
    ),
    { status: response.status, headers },
  );
}

/**
 * A `fetch` whose streamed request body stops after `bytes`, as when the
 * connection drops in the middle of sending. Other requests pass.
 */
export function cutUpload(bytes: number): typeof fetch {
  return async (input, init) => {
    if (!(init?.body instanceof ReadableStream)) {
      return await fetch(input, init);
    }
    const body: ReadableStream<Uint8Array> = init.body;
    const reader = body.getReader();
    let passed = 0;
    return await fetch(input, {
      ...init,
      body: new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = await reader.read();
          if (next.value === undefined) {
            controller.close();
            return;
          }
          const room = bytes - passed;
          passed += next.value.length;
          if (next.value.length <= room) {
            controller.enqueue(next.value);
            return;
          }
          if (room > 0) controller.enqueue(next.value.subarray(0, room));
          await reader.cancel();
          // After what was let through has been sent.
          await sleep(200);
          controller.error(new TypeError("terminated"));
        },
        async cancel() {
          await reader.cancel();
        },
      }),
    });
  };
}

/** A real archive, one of its members renamed: its header is rewritten. */
export async function renamedMember(
  response: Response,
  from: string,
  to: string,
): Promise<Response> {
  assertAnswered(response);
  const archive = Buffer.from(await response.arrayBuffer());
  let found = 0;
  for (let at = 0; at + 512 <= archive.length; at += 512) {
    const header = archive.subarray(at, at + 512);
    if (header.toString("latin1", 0, from.length + 1) !== `${from}\0`) continue;
    found++;
    header.fill(0, 0, 100);
    header.write(to, 0);
    // The checksum is read with its own field as spaces.
    header.fill(" ", 148, 156);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  }
  if (found !== 1) throw new Error(`${found} members are named ${from}.`);
  return new Response(archive, {
    status: response.status,
    headers: { "content-type": "application/x-tar" },
  });
}

export const isMint = (sent: Sent): boolean =>
  sent.method === "POST" && sent.url.pathname.endsWith("/exec-token");

/** A request to the sandbox `id` itself, not to the API. */
export const toSandbox = (sent: Sent, id: string): boolean =>
  sent.url.hostname.startsWith(`${id}-`);

export const text = (answer: unknown, name: string): string => {
  const value = field(answer, name);
  return typeof value === "string" ? value : "";
};

/** The answer is real, and its connection drops when `sever` is called. */
export function severable(
  response: Response,
): { readonly response: Response; readonly sever: () => void } {
  assertAnswered(response);
  const reader = bytesOf(response);
  const { promise: severed, reject } = deferred();
  return {
    response: new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await Promise.race([reader?.read(), severed]);
            if (next?.value === undefined) controller.close();
            else controller.enqueue(next.value);
          } catch (error) {
            await reader?.cancel().catch(() => {});
            controller.error(error);
          }
        },
        async cancel() {
          await reader?.cancel();
        },
      }),
      response,
    ),
    sever: () => reject(new TypeError("terminated")),
  };
}

function ignore() {}

function bytesOf(
  response: Response,
): ReadableStreamDefaultReader<Uint8Array> | undefined {
  const body: ReadableStream<Uint8Array> | null = response.body;
  return body?.getReader();
}

function deferred() {
  let reject: (reason: Error) => void = ignore;
  const promise = new Promise<never>((_, no) => {
    reject = no;
  });
  promise.catch(ignore);
  return { promise, reject };
}
