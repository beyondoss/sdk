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
  TaggedFileStat,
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
    : guest.open(signal);
}

type StatOptions = CallOptions & { etag?: boolean | undefined };

const statKeys: Keys<StatOptions> = { ...callKeys, etag: true };

type EngineStat = Awaited<ReturnType<EngineFiles["write"]>>;

function fileStat<T extends Pick<EngineStat, "mtime">>(
  found: T,
): Omit<T, "mtime"> & { modifiedAt: Date } {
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

/**
 * A text or bytes write, or a delete, that the gateway answered in the
 * sandbox's place: the answer never came, as for a cut connection.
 */
function lostAtGateway(error: unknown, what: string): BeyondError | undefined {
  if (!(error instanceof SandboxError) || !answerLost(error)) return undefined;
  const status = error.wire?.status ?? error.status;
  if (status === undefined) return undefined;
  return new BeyondError(
    "transport",
    `The answer to ${what} never came: it may or may not have been done.`,
    { status, cause: error },
  );
}

/** Whether a write that failed so may still have been carried out. */
function answerLost(error: unknown): boolean {
  if (
    !(error instanceof SandboxError) || error instanceof ConnectError
    || doorError(error) !== undefined
  ) return false;
  // A stream's body that never left whole cannot have changed the file.
  if (error.nothingWritten) return false;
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

/**
 * The caller's stream, passed on chunk for chunk, noting what it failed with:
 * that is thrown as it is, whatever it is, and the engine's errors are not.
 */
function noting(source: ReadableStream<Uint8Array>) {
  const reader = source.getReader();
  const seen: { failed?: { readonly error: unknown } } = {};
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const next = await reader.read();
          if (cancelled) return;
          if (next.done) controller.close();
          else controller.enqueue(next.value);
        } catch (error) {
          if (cancelled) return;
          seen.failed = { error };
          controller.error(error);
        }
      },
      async cancel(reason) {
        cancelled = true;
        await reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
  return { seen, stream };
}

async function write(
  guest: Guest,
  path: string,
  data: string | Uint8Array | ReadableStream<Uint8Array>,
  options: WriteFileOptions,
): Promise<TaggedFileStat> {
  checkOptions("files.write()", options, writeKeys);
  checkPath("path", path);
  const { ifUnchanged, createOnly, signal } = options;
  checkText("ifUnchanged", ifUnchanged);
  checkFlag("createOnly", createOnly);
  if (ifUnchanged !== undefined && createOnly === true) {
    bad("Give ifUnchanged or createOnly, not both.");
  }
  const streamed = data instanceof ReadableStream;
  if (streamed && data.locked) {
    bad("The stream is locked: it is being read, or was already sent.");
  }
  if (!streamed && typeof data !== "string" && !(data instanceof Uint8Array)) {
    bad("data must be a string, a Uint8Array or a ReadableStream.");
  }
  const tapped = streamed ? noting(data) : undefined;
  const condition = createOnly === true
    ? { createOnly }
    : { ifUnchanged };
  try {
    const files = open(guest, signal);
    return fileStat(
      await files.write(
        path,
        tapped?.stream ?? data,
        condition,
      ),
    );
  } catch (error) {
    signal?.throwIfAborted();
    if (tapped?.seen.failed !== undefined) throw tapped.seen.failed.error;
    // Without a condition, text and bytes can just be sent again. A stream
    // cannot, so its caller must know that the file may have changed.
    const guarded = createOnly === true || ifUnchanged !== undefined;
    if ((guarded || streamed) && answerLost(error)) {
      throw new BeyondError(
        "outcome_unknown",
        `The answer for a ${
          guarded ? "guarded" : "streamed"
        } write to ${path} never came: it may or may not have been written. Read the file before writing again.`,
        { cause: error },
      );
    }
    throw lostAtGateway(error, `a write to ${path}`)
      ?? fromEngine(error, guest);
  } finally {
    // The engine closes what it took. What it never got is closed here.
    if (tapped && !tapped.stream.locked) {
      tapped.stream.cancel().catch(() => {});
    }
  }
}

function statOf(guest: Guest): Files["stat"] {
  function stat(
    path: string,
    options: CallOptions & { etag: true },
  ): Promise<TaggedFileStat | null>;
  function stat(
    path: string,
    options?: StatOptions,
  ): Promise<FileStat | null>;
  async function stat(
    path: string,
    options: StatOptions = {},
  ): Promise<FileStat | null> {
    checkOptions("files.stat()", options, statKeys);
    checkPath("path", path);
    const { etag, signal } = options;
    checkFlag("etag", etag);
    const files = open(guest, signal);
    const found = await engine(
      guest,
      signal,
      () => etag === true ? files.stat(path, { etag: true }) : files.stat(path),
    );
    return found === null ? null : fileStat(found);
  }
  return stat;
}

/** `found`, under the folder that was asked for. */
function under(folder: string, found: string): string {
  if (folder === "." || folder === "./") return found;
  return `${folder.replace(/\/+$/, "")}/${found}`;
}

/**
 * The search's paths as `read` opens them. A searched file is answered as it
 * was given; a folder can hold an entry of its own name, so then it is asked.
 */
async function searched<T extends { readonly path: string }>(
  guest: Guest,
  asked: string,
  matches: readonly T[],
  signal: AbortSignal | undefined,
): Promise<T[]> {
  const isFile = matches.some((match) => match.path === asked)
    && (await statOf(guest)(asked, { signal }))?.kind !== "directory";
  return matches.map((match) =>
    isFile ? match : { ...match, path: under(asked, match.path) }
  );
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
    stat: statOf(guest),
    async list(path, options = {}) {
      checkOptions("files.list()", options, listKeys);
      checkPath("path", path);
      const { signal, ...query } = options;
      checkText("glob", query.glob);
      checkCount("depth", query.depth);
      checkCount("limit", query.limit);
      checkFlag("ignore", query.ignore);
      const files = open(guest, signal);
      const listing = await engine(
        guest,
        signal,
        () => files.list(path, query),
      );
      return {
        ...listing,
        entries: listing.entries.map((entry) => ({
          ...entry,
          path: under(path, entry.path),
        })),
      };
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
      const result = await engine(
        guest,
        signal,
        () => files.search({ ...query, pattern }),
      );
      return {
        ...result,
        matches: await searched(guest, query.path, result.matches, signal),
      };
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
        if (!isMissing(error, path)) {
          throw lostAtGateway(error, `the delete of ${path}`)
            ?? fromEngine(error, guest);
        }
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
  return await transferred(guest, signal, () =>
    engineUpload(
      transport,
      typeof sources === "string" ? sources : [...sources],
      remoteDir,
    ));
}

/**
 * A failure of this machine's filesystem, which the engine reports in the words
 * it uses for the sandbox's: an error of Node's own behind it, naming a path.
 */
function localPath(error: unknown): string | undefined {
  if (!(error instanceof SandboxError) || error.status !== undefined) {
    return undefined;
  }
  const { cause } = error;
  return cause instanceof Error && "syscall" in cause && "path" in cause
      && typeof cause.path === "string"
    ? cause.path
    : undefined;
}

/** `engine`, where a local failure says what to check on this machine. */
async function transferred<T>(
  guest: Guest,
  signal: AbortSignal | undefined,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    signal?.throwIfAborted();
    const made = fromEngine(error, guest);
    const path = localPath(error);
    throw path === undefined || !(made instanceof BeyondError)
      ? made
      : Object.assign(made, {
        hint:
          `Check ${path} on this machine: that it is there, is the right kind, and that this program may use it.`,
      });
  }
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
  return await transferred(
    guest,
    signal,
    () => engineDownload(transport, remotePath, localDir),
  );
}
