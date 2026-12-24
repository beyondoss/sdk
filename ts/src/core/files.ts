// `sandbox.files`, `upload` and `download`: the engine's file calls through the
// sandbox's door, with our names, checked options and errors.
import {
  ConnectError,
  download as engineDownload,
  Files as EngineFiles,
  NotADirectoryError,
  NotFoundError,
  ProtocolError,
  SandboxError,
  TimeoutError,
  TransportError,
  upload as engineUpload,
} from "@beyond.dev/execd";
import type { CallOptions } from "../common.js";
import { BeyondError } from "../errors.js";
import type {
  Files,
  FileStat,
  ListFilesOptions,
  ReadFileOptions,
  SearchFilesOptions,
  Transfer,
  WriteFileOptions,
} from "../files.js";
import { doorError, engine, fromEngine } from "./engine-errors.js";
import type { Guest } from "./guest.js";
import { callKeys, checkOptions, type Keys } from "./options.js";

type DeleteOptions = CallOptions & { recursive?: boolean | undefined };

const readKeys: Keys<ReadFileOptions> = {
  ...callKeys,
  offset: true,
  length: true,
};
const writeKeys: Keys<WriteFileOptions> = {
  ...callKeys,
  ifUnchanged: true,
  createOnly: true,
};
const listKeys: Keys<ListFilesOptions> = {
  ...callKeys,
  glob: true,
  depth: true,
  limit: true,
  ignore: true,
};
const searchKeys: Keys<SearchFilesOptions> = {
  ...callKeys,
  path: true,
  literal: true,
  ignoreCase: true,
  glob: true,
  before: true,
  after: true,
  limit: true,
  ignore: true,
};
const deleteKeys: Keys<DeleteOptions> = { ...callKeys, recursive: true };

function bad(message: string): never {
  throw new BeyondError("bad_input", message);
}

function checkPath(name: string, value: unknown): void {
  if (typeof value !== "string" || value === "") {
    bad(`${name} must be a path, as a non-empty string.`);
  }
}

function checkText(name: string, value: unknown): void {
  if (value !== undefined && typeof value !== "string") {
    bad(`${name} must be a string.`);
  }
}

function checkFlag(name: string, value: unknown): void {
  if (value !== undefined && typeof value !== "boolean") {
    bad(`${name} must be true or false.`);
  }
}

function checkCount(name: string, value: unknown): void {
  if (
    value !== undefined
    && !(typeof value === "number" && Number.isSafeInteger(value)
      && value >= 0)
  ) bad(`${name} must be a whole number, 0 or more.`);
}

/** The engine for one call. Its signal is checked before anything is sent. */
function open(guest: Guest, signal: AbortSignal | undefined): EngineFiles {
  signal?.throwIfAborted();
  return new EngineFiles(transportFor(guest, signal));
}

function transportFor(guest: Guest, signal: AbortSignal | undefined) {
  return signal === undefined
    ? guest.transport
    : guest.open(undefined, signal);
}

/**
 * The one place that says what a `FileStat` costs: it always has an `etag`,
 * which the sandbox makes by hashing the whole file.
 */
const WITH_ETAG = { etag: true } as const;

type EngineStat = Awaited<ReturnType<EngineFiles["write"]>>;

function fileStat(found: EngineStat): FileStat {
  const { mtime, ...rest } = found;
  const modifiedAt = new Date(mtime);
  if (Number.isNaN(modifiedAt.getTime())) {
    throw new BeyondError(
      "protocol",
      "The sandbox's answer is not as expected: mtime is not a time.",
    );
  }
  return { ...rest, modifiedAt };
}

/** Whether a write that failed so may still have been carried out. */
function answerLost(error: unknown): boolean {
  if (
    !(error instanceof SandboxError) || error instanceof ConnectError
    || doorError(error) !== undefined
  ) return false;
  const status = error.wire?.status ?? error.status;
  // A gateway's answer says nothing about what the sandbox did.
  if (status !== undefined) return status === 502 || status === 504;
  return error instanceof TransportError || error instanceof TimeoutError
    || error instanceof ProtocolError;
}

/** A missing path, as the sandbox says it: not a sandbox that is gone. */
function isMissing(error: unknown, path: string): boolean {
  if (!(error instanceof SandboxError) || error.wire?.status === 403) {
    return false;
  }
  // `file/` names nothing, but saying it was deleted would be untrue of `file`.
  return error instanceof NotFoundError
    || (error instanceof NotADirectoryError && !path.endsWith("/"));
}

async function readBytes(
  guest: Guest,
  what: string,
  path: string,
  options: ReadFileOptions,
): Promise<Uint8Array> {
  const { offset, max, signal } = range(what, path, options);
  const files = open(guest, signal);
  return await engine(
    guest,
    signal,
    () => files.read(path, { ...offset, ...max }),
  );
}

function range(what: string, path: string, options: ReadFileOptions) {
  checkOptions(what, options, readKeys);
  checkPath("path", path);
  const { offset, length, signal } = options;
  checkCount("offset", offset);
  checkCount("length", length);
  return {
    offset: offset === undefined ? {} : { offset },
    max: length === undefined ? {} : { max: length },
    signal,
  };
}

async function readStream(
  guest: Guest,
  path: string,
  options: ReadFileOptions,
): Promise<ReadableStream<Uint8Array>> {
  const { offset, max, signal } = range(
    "files.readStream()",
    path,
    options,
  );
  const source = open(guest, signal).readStream(path, { ...offset, ...max });
  // The first chunk is read now, so that a missing file is thrown from here.
  let first: IteratorResult<Uint8Array> | undefined = await engine(
    guest,
    signal,
    () => source.next(),
  );
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const next = first
          ?? await engine(guest, signal, () => source.next());
        first = undefined;
        if (next.done === true) controller.close();
        else controller.enqueue(next.value);
      },
      async cancel() {
        await source.return(undefined);
      },
    },
    { highWaterMark: 0 },
  );
}

async function write(
  guest: Guest,
  path: string,
  data: string | Uint8Array | ReadableStream<Uint8Array>,
  options: WriteFileOptions,
): Promise<FileStat> {
  checkOptions("files.write()", options, writeKeys);
  checkPath("path", path);
  const { ifUnchanged, createOnly, signal } = options;
  checkText("ifUnchanged", ifUnchanged);
  checkFlag("createOnly", createOnly);
  if (ifUnchanged !== undefined && createOnly === true) {
    bad("Give ifUnchanged or createOnly, not both.");
  }
  if (data instanceof ReadableStream) {
    throw new BeyondError(
      "not_implemented",
      "files.write() does not take a stream yet: it would have to hold all of it. Use sandbox.upload() for a large file.",
    );
  }
  if (typeof data !== "string" && !(data instanceof Uint8Array)) {
    bad("data must be a string or a Uint8Array.");
  }
  const files = open(guest, signal);
  const condition = createOnly === true
    ? { createOnly }
    : { ifUnchanged };
  try {
    return fileStat(await files.write(path, data, condition));
  } catch (error) {
    signal?.throwIfAborted();
    const guarded = createOnly === true || ifUnchanged !== undefined;
    if (guarded && answerLost(error)) {
      throw new BeyondError(
        "outcome_unknown",
        `The answer for a guarded write to ${path} never came: it may or may not have been written. Read the file before writing again.`,
        { cause: error },
      );
    }
    throw fromEngine(error, guest);
  }
}

async function stat(
  guest: Guest,
  path: string,
  options: CallOptions,
): Promise<FileStat | null> {
  checkOptions("files.stat()", options, callKeys);
  checkPath("path", path);
  const { signal } = options;
  const files = open(guest, signal);
  const found = await engine(
    guest,
    signal,
    () => files.stat(path, WITH_ETAG),
  );
  return found === null ? null : fileStat(found);
}

export function filesOf(guest: Guest): Files {
  return {
    async read(path, options = {}) {
      const bytes = await readBytes(guest, "files.read()", path, options);
      // A byte order mark is part of the file.
      return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    },
    async readBytes(path, options = {}) {
      return await readBytes(guest, "files.readBytes()", path, options);
    },
    async readStream(path, options = {}) {
      return await readStream(guest, path, options);
    },
    async write(path, data, options = {}) {
      return await write(guest, path, data, options);
    },
    async stat(path, options = {}) {
      return await stat(guest, path, options);
    },
    async list(path, options = {}) {
      checkOptions("files.list()", options, listKeys);
      checkPath("path", path);
      const { signal, ...query } = options;
      checkText("glob", query.glob);
      checkCount("depth", query.depth);
      checkCount("limit", query.limit);
      checkFlag("ignore", query.ignore);
      const files = open(guest, signal);
      return await engine(guest, signal, () => files.list(path, query));
    },
    async search(pattern, options) {
      checkOptions("files.search()", options, searchKeys);
      const { signal, ...query } = options;
      checkText("query", pattern);
      checkPath("path", query.path);
      checkText("glob", query.glob);
      checkFlag("literal", query.literal);
      checkFlag("ignoreCase", query.ignoreCase);
      checkFlag("ignore", query.ignore);
      checkCount("before", query.before);
      checkCount("after", query.after);
      checkCount("limit", query.limit);
      const files = open(guest, signal);
      return await engine(
        guest,
        signal,
        () => files.search({ ...query, pattern }),
      );
    },
    async delete(path, options = {}) {
      checkOptions("files.delete()", options, deleteKeys);
      checkPath("path", path);
      const { recursive, signal } = options;
      checkFlag("recursive", recursive);
      const files = open(guest, signal);
      try {
        await files.delete(
          path,
          recursive === undefined ? {} : { recursive },
        );
      } catch (error) {
        signal?.throwIfAborted();
        if (!isMissing(error, path)) throw fromEngine(error, guest);
      }
    },
  };
}

export async function upload(
  guest: Guest,
  sources: string | readonly string[],
  remoteDir: string,
  options: CallOptions = {},
): Promise<Transfer> {
  checkOptions("upload()", options, callKeys);
  const listed = typeof sources === "string" ? [sources] : sources;
  if (!Array.isArray(listed)) bad("sources must be a path or a list of them.");
  for (const source of listed) checkPath("Each source", source);
  checkPath("remoteDir", remoteDir);
  const { signal } = options;
  signal?.throwIfAborted();
  const transport = transportFor(guest, signal);
  return await engine(guest, signal, () =>
    engineUpload(
      transport,
      typeof sources === "string" ? sources : [...sources],
      remoteDir,
    ));
}

export async function download(
  guest: Guest,
  remotePath: string,
  localDir: string,
  options: CallOptions = {},
): Promise<Transfer> {
  checkOptions("download()", options, callKeys);
  checkPath("remotePath", remotePath);
  checkPath("localDir", localDir);
  const { signal } = options;
  signal?.throwIfAborted();
  const transport = transportFor(guest, signal);
  return await engine(
    guest,
    signal,
    () => engineDownload(transport, remotePath, localDir),
  );
}
