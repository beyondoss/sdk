// `sandbox.files`, `upload` and `download`: the engine's file calls through the
// sandbox's door, with our names, checked options and errors.
import {
  download as engineDownload,
  Files as EngineFiles,
  NotADirectoryError,
  NotFoundError,
  SandboxError,
  upload as engineUpload,
} from "@beyond.dev/execd";
import { randomUUID } from "node:crypto";
import {
  type FileHandle,
  mkdir,
  open as openFile,
  rename,
  rm,
  stat as statLocal,
} from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import type { CallOptions } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type {
  Files,
  FileStat,
  ListFilesOptions,
  ReadFileOptions,
  ReadWholeFileOptions,
  SearchFilesOptions,
  TaggedFileStat,
  Transfer,
  WriteFileOptions,
} from "../files.js";
import { changeError, engine, fromEngine } from "./engine-errors.js";
import { hinted } from "./fail.js";
import type { Guest } from "./guest.js";
import { MOST_HELD_BYTES } from "./http.js";
import { callKeys, checkOptions, type Keys } from "./options.js";
import { stageFolder } from "./staged-folder.js";

type DeleteOptions = CallOptions & { recursive?: boolean | undefined };

const readKeys: Keys<ReadFileOptions> = {
  ...callKeys,
  offset: true,
  length: true,
};
const wholeKeys: Keys<ReadWholeFileOptions> = { ...readKeys, maxBytes: true };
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

/** A missing path, as the sandbox says it: not a sandbox that is gone. */
function isMissing(error: unknown, path: string): boolean {
  if (!(error instanceof SandboxError) || error.wire?.status === 403) {
    return false;
  }
  // `file/` names nothing, but saying it was deleted would be untrue of `file`.
  return error instanceof NotFoundError
    || (error instanceof NotADirectoryError && !path.endsWith("/"));
}

/** All that was asked for, in one piece, and no more of it than may be held. */
async function readWhole(
  guest: Guest,
  what: string,
  path: string,
  options: ReadWholeFileOptions,
): Promise<Uint8Array> {
  checkOptions(what, options, wholeKeys);
  const { maxBytes, ...asked } = options;
  if (
    maxBytes !== undefined
    && !(Number.isSafeInteger(maxBytes) && maxBytes > 0)
  ) bad("maxBytes must be a whole number above 0.");
  const { offset, max, signal } = range(what, path, asked);
  const { length } = asked;
  // A part asks for its own length, and `maxBytes` can only lower that.
  const most = maxBytes === undefined
    ? length ?? MOST_HELD_BYTES
    : Math.min(maxBytes, length ?? maxBytes);
  const files = open(guest, signal);
  return await engine(guest, signal, async () => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const source = files.readStream(path, { ...offset, ...max });
    for await (const chunk of source) {
      size += chunk.length;
      // Leaving the loop cancels the request.
      if (size > most) throw tooMuch(what, path, most);
      chunks.push(chunk);
    }
    return joined(chunks, size);
  });
}

function tooMuch(what: string, path: string, most: number): BeyondError {
  return hinted(
    new BeyondError(
      "output_too_large",
      `${what}: ${path} is more than the ${most} bytes this read holds.`,
    ),
    "Read it in parts with offset and length, or pass it on with files.readStream(). maxBytes raises the cap.",
  );
}

function joined(chunks: readonly Uint8Array[], size: number): Uint8Array {
  const [first] = chunks;
  if (first !== undefined && chunks.length === 1) return first;
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole;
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
    const failure = changeError(
      guest,
      error,
      `the write to ${path}`,
      streamed || createOnly === true || ifUnchanged !== undefined
        ? "Read the file before writing again."
        : "Write it again: the result is the same.",
    );
    // Text or bytes with no condition can simply be sent again.
    throw !streamed && createOnly !== true && ifUnchanged === undefined
        && isBeyondError(failure, "outcome_unknown")
      ? Object.assign(failure, { retryable: true })
      : failure;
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
      const bytes = await readWhole(guest, "files.read()", path, options);
      try {
        // A byte order mark is part of the file.
        return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
      } catch (error) {
        // The runtime holds longer bytes than it does text.
        throw hinted(
          new BeyondError(
            "output_too_large",
            `files.read(): ${path} is more text than a string can hold here.`,
            { cause: error },
          ),
          "Use files.readBytes() or files.readStream().",
        );
      }
    },
    async readBytes(path, options = {}) {
      return await readWhole(guest, "files.readBytes()", path, options);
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
        skippedIgnored: query.ignore === true,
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
        skippedIgnored: query.ignore !== false,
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
          const failure = changeError(
            guest,
            error,
            `the delete of ${path}`,
            "Delete it again: a path already gone is success.",
          );
          throw isBeyondError(failure, "outcome_unknown")
            ? Object.assign(failure, { retryable: true })
            : failure;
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
  // A file is a list of one, as `cp` reads it. A folder stays its contents,
  // and what is not there is the engine's to say.
  const from = typeof sources !== "string"
    ? [...sources]
    : await localKind(sources) === "file"
    ? [sources]
    : sources;
  const transport = transportFor(guest, signal);
  return await transferred(
    guest,
    signal,
    () => engineUpload(transport, from, remoteDir),
  );
}

/** What is at `path` on this machine, links followed. */
async function localKind(
  path: string,
): Promise<"file" | "directory" | undefined> {
  try {
    const found = await statLocal(path);
    return found.isFile()
      ? "file"
      : found.isDirectory()
      ? "directory"
      : undefined;
  } catch {
    // What then uses the path says why it cannot be.
    return undefined;
  }
}

const localHint = (path: string) =>
  `Check ${path} on this machine: that it is there, is the right kind, and that this program may use it.`;

/** A failure to write `path` here, under the code a folder's copy gives it. */
function localFailure(path: string, error: unknown): unknown {
  if (
    !(error instanceof Error && "syscall" in error && "code" in error)
  ) return error;
  const code = error.code === "ENOENT"
    ? "not_found"
    : error.code === "EACCES" || error.code === "EPERM"
    ? "permission_denied"
    : error.code === "ENOTDIR" || error.code === "EEXIST"
    ? "not_a_directory"
    : error.code === "EISDIR"
    ? "is_directory"
    : "io";
  return hinted(
    new BeyondError(code, error.message, { cause: error }),
    localHint(path),
  );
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

/**
 * `engine`, where a local failure says what to check on this machine. `shown`
 * gives a path there the name the caller knows it by.
 */
async function transferred<T>(
  guest: Guest,
  signal: AbortSignal | undefined,
  call: () => Promise<T>,
  shown: (text: string) => string = (text) => text,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    signal?.throwIfAborted();
    const made = fromEngine(error, guest);
    const path = localPath(error);
    if (path === undefined || !(made instanceof BeyondError)) throw made;
    made.message = shown(made.message);
    throw hinted(made, localHint(shown(path)));
  }
}

/**
 * One file, written beside its place and then moved there: a cut copy leaves
 * nothing, and a link standing there is replaced, not written through. Only the
 * bytes and the mode are the sandbox's to say, never a name.
 */
async function downloadFile(
  guest: Guest,
  remotePath: string,
  found: FileStat,
  local: string,
  signal: AbortSignal | undefined,
): Promise<Transfer> {
  const source = open(guest, signal).readStream(remotePath);
  const next = () => engine(guest, signal, () => source.next());
  // Read once before anything is made here.
  let chunk = await next();
  const into = local.endsWith("/") || await localKind(local) === "directory";
  const target = into ? join(local, posix.basename(remotePath)) : local;
  const staged = join(dirname(target), `.download-${randomUUID()}`);
  let file: FileHandle | undefined;
  let bytes = 0;
  try {
    await mkdir(dirname(target), { recursive: true });
    file = await openFile(staged, "wx", 0o600);
    while (chunk.done !== true) {
      await file.writeFile(chunk.value);
      bytes += chunk.value.length;
      chunk = await next();
    }
    await file.chmod(Number.parseInt(found.mode, 8) & 0o777);
    await file.utimes(found.modifiedAt, found.modifiedAt);
    await file.close();
    await rename(staged, target);
  } catch (error) {
    await source.return(undefined);
    // The first failure is the one to report.
    await file?.close().catch(() => {});
    await rm(staged, { force: true }).catch(() => {});
    throw localFailure(target, error);
  }
  return {
    files: 1,
    dirs: 0,
    links: 0,
    bytes,
    skippedLinks: [],
    skippedLinkCount: 0,
  };
}

export async function download(
  guest: Guest,
  remotePath: string,
  local: string,
  options: CallOptions = {},
): Promise<Transfer> {
  checkOptions("download()", options, callKeys);
  checkPath("remotePath", remotePath);
  checkPath("local", local);
  const { signal } = options;
  const found = await statOf(guest)(remotePath, { signal });
  if (found === null) {
    throw hinted(
      new BeyondError(
        "not_found",
        `download ${remotePath}: no such file or directory`,
      ),
      "Check the path in the sandbox: files.stat says what is there.",
    );
  }
  if (found.kind === "file") {
    return await downloadFile(guest, remotePath, found, local, signal);
  }
  return await downloadFolder(guest, remotePath, local, signal);
}

/**
 * The engine's words for an entry it will not make: a character or block device
 * or a FIFO, by the archive's type for each.
 */
const SPECIAL = /^(?:io: )?(.*): unsupported member type '[346]'$/s;

async function downloadFolder(
  guest: Guest,
  remotePath: string,
  local: string,
  signal: AbortSignal | undefined,
): Promise<Transfer> {
  const transport = transportFor(guest, signal);
  const staged = await stageFolder(local).catch((error: unknown) => {
    throw localFailure(local, error);
  });
  try {
    const copied = await transferred(
      guest,
      signal,
      () => engineDownload(transport, remotePath, staged.path),
      (text) => text.replaceAll(staged.path, local),
    );
    signal?.throwIfAborted();
    await staged.commit();
    return copied;
  } catch (error) {
    const entry = error instanceof BeyondError
      ? SPECIAL.exec(error.message)?.[1]
      : undefined;
    if (entry === undefined) throw localFailure(local, error);
    throw hinted(
      new BeyondError(
        "io",
        `download ${remotePath}: ${entry} is a FIFO or a device, which cannot be copied. Nothing was changed.`,
        { cause: error },
      ),
      "Delete it in the sandbox, or pack the folder there with tar and download that one file.",
    );
  } finally {
    await staged.discard();
  }
}
