// What a test holds of something that came from Python, and the calls on it.
import { BeyondError, type ErrorCode } from "@beyond.dev/sdk";
import { AsyncLocalStorage } from "node:async_hooks";
import { inspect } from "node:util";
import { field } from "../ledger.ts";
import { SDK } from "../mode.ts";
import { skip } from "../skip.ts";
import { encode, heardEvent, thrownBy } from "./encode.ts";
import {
  answerTo,
  environment,
  next,
  on as heard,
  send,
  start,
} from "./process.ts";
import { respell } from "./words.ts";

interface State {
  /** Its reference in the driver. */
  readonly ref: string;
  has: ReadonlySet<string>;
  data: ReadonlyMap<string, unknown>;
  repr: string;
  unprinted: readonly string[];
  urls: unknown;
  /** The signal of the call that made it, which ends its iteration too. */
  signal: AbortSignal | undefined;
}

const standIns = new WeakMap<object, State>();
const byRef = new Map<string, object>();

export const isStandIn = (value: unknown): boolean =>
  typeof value === "object" && value !== null && standIns.has(value);

const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [];

/** The driver's code is one of the SDK's; a test that expects another fails. */
const isCode = (code: string): code is ErrorCode => code !== "";

export function errorFrom(wire: unknown): BeyondError {
  const fields = new Map<string, unknown>();
  const given = field(wire, "fields");
  if (record(given)) {
    for (const [name, value] of Object.entries(given)) {
      fields.set(name, revive(value));
    }
  }
  const hint = fields.get("hint");
  if (typeof hint === "string") fields.set("hint", respell(hint));
  const code = String(field(wire, "code"));
  if (!isCode(code)) throw new Error("The driver sent an error with no code.");
  const error = new BeyondError(code, respell(String(field(wire, "message"))));
  Object.assign(error, Object.fromEntries(fields));
  return error;
}

export function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (!record(value)) return value;
  if ("$date" in value) return new Date(String(value["$date"]));
  if ("$inf" in value) return Infinity;
  if ("$big" in value) return BigInt(String(value["$big"]));
  if ("$undefined" in value) return undefined;
  if ("$secret" in value) return redacted(String(value["$secret"]));
  if ("$bytes" in value) return bytes(value["$bytes"]);
  if ("$stream" in value) return byteStream(String(value["$stream"]));
  if ("$ref" in value) return standIn(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, revive(item)]),
  );
}

const bytes = (base64: unknown): Uint8Array =>
  new Uint8Array(Buffer.from(String(base64), "base64"));

function redacted(secret: string) {
  return Object.freeze({
    reveal: () => secret,
    toString: () => "[redacted]",
    toJSON: () => "[redacted]",
    [inspect.custom]: () => "[redacted]",
  });
}

function update(state: State, wire: Readonly<Record<string, unknown>>): void {
  const data = wire["data"];
  state.has = new Set(texts(wire["has"]));
  state.data = new Map(record(data) ? Object.entries(data) : []);
  state.repr = String(wire["repr"]);
  state.unprinted = texts(wire["unprinted"]);
  state.urls = wire["urls"];
}

function read(state: State, name: string): unknown {
  const value = state.data.get(name);
  const thrown = field(value, "$throws");
  if (thrown !== undefined) throw errorFrom(thrown);
  return revive(value);
}

function url(state: State, port?: number): unknown {
  const found = port === undefined
    ? field(state.urls, "default")
    : field(field(state.urls, "ports"), String(port))
      ?? field(state.urls, "other");
  const thrown = field(found, "$throws");
  if (thrown !== undefined) throw errorFrom(thrown);
  return field(found, "url");
}

function standIn(wire: Readonly<Record<string, unknown>>): object {
  const ref = String(wire["$ref"]);
  const items = wire["items"];
  const known = byRef.get(ref);
  if (known !== undefined) {
    const state = standIns.get(known);
    if (state !== undefined) update(state, wire);
    return known;
  }
  const state: State = {
    ref,
    has: new Set(),
    data: new Map(),
    repr: "",
    unprinted: [],
    urls: undefined,
    signal: undefined,
  };
  update(state, wire);
  const disposal = wire["disposable"] === true
    ? {
      [Symbol.asyncDispose]: async () => {
        await call(ref, ["$dispose"], []);
      },
    }
    : {};
  const made: object = Array.isArray(items)
    ? Object.assign(items.map(revive), disposal)
    : handle(state, disposal);
  standIns.set(made, state);
  byRef.set(ref, made);
  return made;
}

/** An object of the SDK: what it says is read at once, the rest is called. */
function handle(state: State, disposal: object): object {
  const own = {
    ...disposal,
    // What it prints as is Python's own answer. Python has no JSON form: this
    // is what the object holds, so that a test can read all of it at once.
    [inspect.custom]: () => state.repr,
    toJSON: () =>
      Object.fromEntries(
        [...state.data.keys()]
          .filter((name) => !state.unprinted.includes(name))
          .map((name) => [name, read(state, name)]),
      ),
    [Symbol.asyncIterator]: () => iterate(state.ref, state.signal),
  };
  return new Proxy(own, {
    get(target, name, receiver): unknown {
      if (name in target || typeof name === "symbol") {
        return Reflect.get(target, name, receiver);
      }
      if (name === "then") return undefined;
      if (state.data.has(name)) return read(state, name);
      if (name === "url" && state.urls !== undefined) {
        return (port?: number) => url(state, port);
      }
      return path(state.ref, [name]);
    },
    has: (target, name) =>
      name in target || (typeof name === "string" && state.data.has(name)),
  });
}

/** `on.a.b`: a method when called, and the way to one when read. */
export function path(on: string, names: readonly string[]): object {
  return new Proxy(function() {}, {
    get: (_, name) => {
      if (typeof name === "symbol" || name === "then") return undefined;
      return path(on, [...names, name]);
    },
    apply: (_, __, args: unknown[]) => {
      // Printed, a path says where it leads: it holds nothing of Python's.
      if (["toString", "toJSON"].includes(names.at(-1) ?? "")) {
        return [on, ...names.slice(0, -1)].join(".");
      }
      const { args: rest, signal } = signalOf(args);
      return answered(async () => await call(on, names, rest, signal), signal);
    },
  });
}

/**
 * The answer of a call before it has come. TypeScript returns some things at
 * once (a list, a job's output, the logs, another scope's jobs): this can be
 * awaited, iterated, read a page at a time or called further, and once the
 * answer is here what it says is read from it.
 */
function answered(
  work: () => Promise<unknown>,
  signal: AbortSignal | undefined,
): object {
  let settled: unknown;
  // Not a second promise: a failure that nobody waits for still shows.
  const answer = (async () => {
    settled = await work();
    const state = stateOf(settled);
    if (state !== undefined) state.signal ??= signal;
    return settled;
  })();
  const listable = Object.assign(answer, {
    async page(...args: unknown[]): Promise<unknown> {
      return await call(refOf(await answer), ["page"], args);
    },
    async *[Symbol.asyncIterator]() {
      yield* iterate(refOf(await answer), signal);
    },
  });
  return new Proxy(listable, {
    get(target, name): unknown {
      if (name in target || typeof name === "symbol") {
        const own: unknown = Reflect.get(target, name);
        return typeof own === "function" ? own.bind(target) : own;
      }
      if (typeof settled === "object" && settled !== null) {
        return Reflect.get(settled, name);
      }
      return (...args: unknown[]) =>
        answered(
          async () => await call(refOf(await answer), [name], args),
          signal,
        );
    },
  });
}

const stateOf = (value: unknown): State | undefined =>
  typeof value === "object" && value !== null
    ? standIns.get(value)
    : undefined;

function refOf(value: unknown): string {
  const state = stateOf(value);
  if (state === undefined) throw new Error("This answer is not an object.");
  return state.ref;
}

async function* iterate(
  on: string,
  signal: AbortSignal | undefined,
): AsyncGenerator<unknown, void, void> {
  const source = refOf(await call(on, ["$iter"], [], signal));
  let done = false;
  try {
    for (;;) {
      const came = await ask(source, ["$next"], [], signal);
      if (field(came, "done") === true) {
        done = true;
        return;
      }
      yield revive(field(came, "value"));
    }
  } finally {
    if (!done) await call(source, ["$close"], []);
  }
}

/** A file read as a stream: the driver holds it open until its end. */
function byteStream(ref: string): ReadableStream<Uint8Array> {
  const signal = opening.get(ref);
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const came = await ask(ref, ["$next"], [], signal);
        if (field(came, "done") === true) controller.close();
        else {
          const chunk = revive(field(came, "value"));
          if (!(chunk instanceof Uint8Array)) throw new Error("Not bytes.");
          controller.enqueue(chunk);
        }
      },
      async cancel() {
        await call(ref, ["$close"], []);
      },
    },
    { highWaterMark: 0 },
  );
}

const opening = new Map<string, AbortSignal>();

/** Takes the caller's `signal` out of the options: here it cancels the call. */
function signalOf(
  args: readonly unknown[],
): { args: unknown[]; signal: AbortSignal | undefined } {
  let signal: AbortSignal | undefined;
  const rest = args.map((arg) => {
    const given = field(arg, "signal");
    if (!(given instanceof AbortSignal) || !record(arg)) return arg;
    signal = given;
    const { signal: _, ...others } = arg;
    return others;
  });
  return { args: rest, signal };
}

/**
 * A request being answered: a cancel made inside it goes after its answer. Once
 * it is answered there is nothing to wait for, though its body still streams.
 */
export const relaying = new AsyncLocalStorage<
  { later: (() => void)[] | undefined }
>();

/** The driver's answer, after what it changed is taken in. */
async function ask(
  on: string,
  names: readonly string[],
  args: readonly unknown[],
  signal: AbortSignal | undefined,
): Promise<unknown> {
  if (signal !== undefined && SDK === "python-sync") {
    skip("the sync client cannot be cancelled: only Ctrl-C stops it");
  }
  start();
  const id = next();
  const env = environment();
  const came = answerTo(id);
  const given = args.map(encode);
  send({
    t: "call",
    id,
    on,
    path: names,
    args: given,
    cancelled: signal?.aborted ?? false,
    env,
  });
  const cancel = () => {
    const later = relaying.getStore()?.later;
    if (later === undefined) send({ t: "cancel", id });
    else later.push(() => send({ t: "cancel", id }));
  };
  if (signal?.aborted === false) signal.addEventListener("abort", cancel);
  let answer: unknown;
  try {
    answer = await came;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  const changed = field(answer, "self");
  if (Array.isArray(changed)) changed.map(revive);
  const stream = field(field(answer, "value"), "$stream");
  if (typeof stream === "string" && signal !== undefined) {
    opening.set(stream, signal);
  }
  const error = field(answer, "error");
  if (error !== undefined) throw errorFrom(error);
  if (field(answer, "cancelled") === true) {
    throw signal?.reason
      ?? new Error("The driver cancelled an uncancelled call.");
  }
  const source = field(answer, "source");
  if (typeof source === "string") throw thrownBy(source);
  const unknown = field(answer, "unknown");
  if (unknown !== undefined) {
    throw new Error(`The Python SDK has no such call: ${inspect(unknown)}`);
  }
  const crash = field(answer, "crash");
  if (typeof crash === "string") throw new Error(`Python raised ${crash}`);
  return answer;
}

export async function call(
  on: string,
  names: readonly string[],
  args: readonly unknown[],
  signal?: AbortSignal,
): Promise<unknown> {
  return revive(field(await ask(on, names, args, signal), "value"));
}

heard("event", (message) => {
  heardEvent(
    String(field(message, "callback")),
    revive(field(message, "value")),
  );
});

heard("warning", (message) => {
  const warning = new Error(respell(String(field(message, "message"))));
  warning.name = String(field(message, "name"));
  const fields = revive(field(message, "fields") ?? {});
  process.emitWarning(Object.assign(warning, fields));
});
