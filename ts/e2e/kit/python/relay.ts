// A client's requests, to the API and to a sandbox, come here from Python: the
// client's `fetch` sees and changes them as it would TypeScript's own.
import { AsyncResource } from "node:async_hooks";
import { field } from "../ledger.ts";
import { on, send } from "./process.ts";
import { relaying } from "./standin.ts";

/** Stands for the API key in a message: the key itself is never written. */
const KEY = "$BEYOND_API_KEY";

/** A client's `fetch` gets this on its `init`: send it from Python. */
const NATIVE = Symbol("native");

type Native = (body: unknown) => Promise<Response>;

export async function throughPython(
  _: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const native: unknown = init === undefined
    ? undefined
    : Reflect.get(init, NATIVE);
  if (typeof native !== "function") {
    throw new Error("Only a Python client's request can be sent from Python.");
  }
  const response: unknown = await Reflect.apply(native, undefined, [
    init?.body,
  ]);
  if (!(response instanceof Response)) throw new Error("No response.");
  return response;
}

const fetches = new Map<string, typeof fetch>();

export function watched(client: string, watch: Function): void {
  const theirs: typeof fetch = async (input, init) => {
    const answer: unknown = await Reflect.apply(watch, undefined, [
      input,
      init,
    ]);
    if (!(answer instanceof Response)) throw new TypeError("No response.");
    return answer;
  };
  fetches.set(client, AsyncResource.bind(theirs));
}

interface Relayed {
  readonly abort: AbortController;
  /** Waits for what Python's own request came back with: its head, or a chunk. */
  native: ((message: unknown) => void) | undefined;
  /** Waits for the next of a streamed request body. */
  asked: ((message: unknown) => void) | undefined;
  /** What Python's own request is to send, when the body is streamed. */
  sending: ReadableStreamDefaultReader<Uint8Array> | undefined;
  /** The body of what the client's `fetch` gave, which Python reads. */
  body: ReadableStreamDefaultReader<Uint8Array> | undefined;
}

const relayed = new Map<number, Relayed>();

/** What Python's own request says next, after `asked` is sent. */
function fromPython(request: Relayed, asked: object): Promise<unknown> {
  const came = new Promise<unknown>((resolve) => request.native = resolve);
  send(asked);
  return came;
}

const decoded = (chunk: unknown): Uint8Array =>
  new Uint8Array(Buffer.from(String(field(chunk, "data")), "base64"));

/** A request body that Python holds, a chunk at a time. */
function upload(q: number, request: Relayed): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const chunk = await new Promise<unknown>((resolve) => {
          request.asked = resolve;
          send({ t: "pull_body", q });
        });
        if (field(chunk, "failed") !== undefined) {
          controller.error(new TypeError("terminated"));
        } else if (field(chunk, "end") === true) controller.close();
        else controller.enqueue(decoded(chunk));
      },
    },
    { highWaterMark: 0 },
  );
}

/** The next of the body Python's own request sends, as the `fetch` passed it. */
async function pushed(q: number): Promise<void> {
  const reader = relayed.get(q)?.sending;
  try {
    const next = await reader?.read();
    send(
      next?.value === undefined
        ? { t: "chunk", q, end: true }
        : { t: "chunk", q, data: Buffer.from(next.value).toString("base64") },
    );
  } catch (error) {
    send({
      t: "chunk",
      q,
      failed: "write",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Python's own request and its answer, the body passed on as it is read. */
async function sendNative(
  q: number,
  request: Relayed,
  sent: unknown,
): Promise<Response> {
  const streamed = sent instanceof ReadableStream;
  if (streamed) request.sending = sent.getReader();
  const head = await fromPython(request, {
    t: "reply",
    q,
    native: true,
    streamed,
  });
  if (field(head, "failed") !== undefined) throw new TypeError("fetch failed");
  const status = Number(field(head, "status"));
  const headers = new Headers();
  const pairs = field(head, "headers");
  for (const pair of Array.isArray(pairs) ? pairs : []) {
    const [name = "", value = ""] = Array.isArray(pair) ? pair.map(String) : [];
    headers.append(name, value);
  }
  if (status === 204 || status === 205 || status === 304) {
    return new Response(null, { status, headers });
  }
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        // As a real `fetch`: its signal ends the body too.
        request.abort.signal.addEventListener("abort", () => {
          if (!cancelled) controller.error(request.abort.signal.reason);
        });
      },
      async pull(controller) {
        const chunk = await fromPython(request, { t: "pull_native", q });
        if (cancelled || request.abort.signal.aborted) return;
        if (field(chunk, "failed") !== undefined) {
          controller.error(new TypeError("terminated"));
        } else if (field(chunk, "end") === true) controller.close();
        else controller.enqueue(decoded(chunk));
      },
      cancel() {
        cancelled = true;
        send({ t: "drop_native", q });
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { status, headers });
}

function requestOf(
  message: unknown,
  q: number,
  request: Relayed,
): RequestInit {
  const key = process.env["BEYOND_API_KEY"] ?? "";
  const pairs = field(message, "headers");
  const headers = new Headers();
  for (const pair of Array.isArray(pairs) ? pairs : []) {
    const [name = "", value = ""] = Array.isArray(pair) ? pair.map(String) : [];
    headers.append(name, value.replace(KEY, () => key));
  }
  const bytes = Buffer.from(String(field(message, "body")), "base64");
  const whole = headers.get("content-type")?.includes("json") === true
    ? bytes.toString("utf8")
    : new Uint8Array(bytes);
  const streamed = field(message, "streamed") === true;
  const init: RequestInit & { duplex?: "half" } = {
    method: String(field(message, "method")),
    headers,
    body: streamed
      ? upload(q, request)
      : bytes.length === 0
      ? null
      : whole,
    redirect: "manual",
    signal: request.abort.signal,
  };
  if (streamed) init.duplex = "half";
  return init;
}

async function relay(message: unknown): Promise<void> {
  const q = Number(field(message, "q"));
  const fetchOf = fetches.get(String(field(message, "client")));
  if (fetchOf === undefined) throw new Error("A request of an unknown client.");
  const request: Relayed = {
    abort: new AbortController(),
    native: undefined,
    asked: undefined,
    sending: undefined,
    body: undefined,
  };
  relayed.set(q, request);
  let failed = false;
  const native: Native = async (body) => {
    try {
      return await sendNative(q, request, body);
    } catch (error) {
      failed = true;
      throw error;
    }
  };
  const init = requestOf(message, q, request);
  Object.assign(init, { [NATIVE]: native });
  const later: (() => void)[] = [];
  const answering: { later: (() => void)[] | undefined } = { later };
  await relaying.run(answering, async () => {
    try {
      const response = await fetchOf(String(field(message, "url")), init);
      request.body = response.body?.getReader();
      send({
        t: "reply",
        q,
        response: {
          status: response.status,
          headers: [...response.headers],
        },
      });
    } catch (error) {
      // Not `field`: an error's `cause` and `message` are not enumerable.
      const cause = error instanceof Error ? error.cause : undefined;
      // A port that `fetch` will not dial: nothing was sent either.
      const refused = field(cause, "code") === "ECONNREFUSED"
        || (cause instanceof Error && cause.message === "bad port");
      send(
        // Python raises its own error again, with its own words.
        failed ? { t: "reply", q, keep: true } : {
          t: "reply",
          q,
          failed: refused ? "connect" : "read",
          message: error instanceof Error ? error.message : String(error),
        },
      );
    }
  });
  answering.later = undefined;
  for (const cancel of later) cancel();
}

/** The next chunk of the answer the client's `fetch` gave. */
async function pulled(q: number): Promise<void> {
  const reader = relayed.get(q)?.body;
  try {
    const next = await reader?.read();
    send(
      next?.value === undefined
        ? { t: "chunk", q, end: true }
        : { t: "chunk", q, data: Buffer.from(next.value).toString("base64") },
    );
  } catch (error) {
    send({
      t: "chunk",
      q,
      failed: "read",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

const q = (message: unknown): number => Number(field(message, "q"));

on("ask", (message) => void relay(message));
on("native", (message) => relayed.get(q(message))?.native?.(message));
on("body", (message) => relayed.get(q(message))?.asked?.(message));
on("push", (message) => void pushed(q(message)));
on("pull", (message) => void pulled(q(message)));
on("ask_cancel", (message) => relayed.get(q(message))?.abort.abort());
/** Python is done with the answer, read to its end or not. */
on("drop", (message) => {
  const request = relayed.get(q(message));
  relayed.delete(q(message));
  // Cancelling one that failed says so again: it was heard the first time.
  request?.body?.cancel().catch(() => {});
});
