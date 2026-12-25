// What goes to Python: values as they are, and what JSON has no word for under
// a mark that the driver reads.
import { AsyncResource } from "node:async_hooks";
import { field } from "../ledger.ts";
import { next, on, send } from "./process.ts";

const listeners = new Map<string, (value: unknown) => unknown>();

/** Bytes the SDK reads a piece at a time, from a stream of the test's. */
interface Source {
  readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  /** What the stream threw, to be thrown to the test again as it was. */
  failure?: { readonly error: unknown };
}

const sources = new Map<string, Source>();

const iterable = (value: object): value is AsyncIterable<Uint8Array> =>
  Symbol.asyncIterator in value;

const readable = (value: object): ReadableStream<Uint8Array> | undefined => {
  if (value instanceof ReadableStream) return value;
  if (value instanceof Blob) return value.stream();
  return iterable(value) ? ReadableStream.from(value) : undefined;
};

export function encode(value: unknown): unknown {
  if (value instanceof Date) {
    // One that is no date has no ISO form: Python gets the words, and refuses.
    const known = !Number.isNaN(value.getTime());
    return { $date: known ? value.toISOString() : String(value) };
  }
  // JSON has no word for these: it would send `null`, which means something.
  if (typeof value === "number" && !Number.isFinite(value)) {
    return { $number: String(value) };
  }
  if (typeof value === "bigint") return { $big: String(value) };
  if (typeof value === "function") {
    const ref = `f${next()}`;
    const listener = (...args: unknown[]): unknown =>
      Reflect.apply(value, undefined, args);
    listeners.set(ref, AsyncResource.bind(listener));
    return { $callback: ref };
  }
  if (Array.isArray(value)) return value.map(encode);
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Uint8Array) {
    return { $bytes: Buffer.from(value).toString("base64") };
  }
  if (value instanceof RegExp) {
    return { $regex: value.source, flags: value.flags };
  }
  // Someone else reads it: Python is given a value it cannot read either.
  if (value instanceof ReadableStream && value.locked) {
    return { $unreadable: true };
  }
  const stream = readable(value);
  if (stream !== undefined) {
    const ref = `s${next()}`;
    sources.set(ref, { reader: stream.getReader() });
    return { $source: ref };
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, encode(item)]),
  );
}

/** What the test's own stream threw, when the call failed with it. */
export function thrownBy(ref: string): unknown {
  return sources.get(ref)?.failure?.error;
}

export function heardEvent(callback: string, value: unknown): void {
  listeners.get(callback)?.(value);
}

async function read(ref: string): Promise<void> {
  const source = sources.get(ref);
  try {
    const got = await source?.reader.read();
    send(
      got?.value === undefined
        ? { t: "source_chunk", s: ref, end: true }
        : {
          t: "source_chunk",
          s: ref,
          data: Buffer.from(got.value).toString("base64"),
        },
    );
  } catch (error) {
    if (source !== undefined) source.failure = { error };
    send({
      t: "source_chunk",
      s: ref,
      failed: error instanceof Error ? error.message : String(error),
    });
  }
}

on("source_pull", (message) => void read(String(field(message, "s"))));
on("source_drop", (message) => {
  const source = sources.get(String(field(message, "s")));
  // Cancelling one that failed says so again: it was heard the first time.
  source?.reader.cancel().catch(() => {});
});
