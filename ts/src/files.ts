import type { CallOptions } from "./common.js";

export type { SkippedLink, Transfer } from "@beyond.dev/execd";

/**
 * What a path is. `symlink` is the target when the path is a link.
 *
 * @example
 * const stat = await sandbox.files.stat("a.txt");
 */
export interface FileStat {
  readonly path: string;
  readonly kind: "file" | "directory" | "other";
  readonly size: number;
  /** Octal permission bits, such as `"0644"`. */
  readonly mode: string;
  readonly modifiedAt: Date;
  readonly writable: boolean;
  readonly symlink?: string;
}

/**
 * A `FileStat` with the file's ETag: what `write` answers, and `stat` when
 * asked.
 *
 * @example
 * const stat = await sandbox.files.stat("a.txt", { etag: true });
 */
export interface TaggedFileStat extends FileStat {
  /** Changes on every write, even of the same bytes. Pass to `write` as `ifUnchanged`. */
  readonly etag: string;
}

/**
 * A byte range of a file.
 *
 * @example
 * await sandbox.files.readBytes("big.bin", { offset: 0, length: 1024 });
 */
export interface ReadFileOptions extends CallOptions {
  offset?: number | undefined;
  length?: number | undefined;
}

/**
 * A read that gives the whole of what it asks for in one value.
 *
 * @example
 * await sandbox.files.readBytes("dump.bin", { maxBytes: 256 * 1024 * 1024 });
 */
export interface ReadWholeFileOptions extends ReadFileOptions {
  /**
   * The most bytes to hold. More throws `output_too_large`. Default 64 MiB, or
   * `length` for a part.
   */
  maxBytes?: number | undefined;
}

/**
 * Guards against overwriting someone else's change: at most one of the two.
 * `precondition_failed` is thrown and nothing is written.
 *
 * @example
 * const before = await sandbox.files.stat("config.json", { etag: true });
 * if (before) await sandbox.files.write("config.json", "{}", { ifUnchanged: before.etag });
 */
export type WriteFileOptions =
  & CallOptions
  & (
    | { ifUnchanged?: string | undefined; createOnly?: never }
    | { createOnly: true; ifUnchanged?: never }
  );

/**
 * Whether a long answer was cut, and by which limit.
 *
 * @example
 * if (listing.truncated) console.log(listing.truncatedBy);
 */
export type Truncation =
  | { readonly truncated: false }
  | { readonly truncated: true; readonly truncatedBy: "limit" | "scan" };

/**
 * One entry of a folder listing.
 *
 * @example
 * const folders = listing.entries.filter((e) => e.kind === "directory");
 */
export interface FileEntry {
  /**
   * The folder you listed joined with the entry's name under it: pass it back to
   * `read` as it is.
   */
  readonly path: string;
  readonly kind: "file" | "directory" | "other";
  readonly size: number;
  readonly symlink?: string;
}

/**
 * Options of `list`. Everything in the folder is listed, ignored files and
 * `.git` too.
 *
 * @example
 * await sandbox.files.list("src", { glob: "*.ts", depth: 3 });
 */
export interface ListFilesOptions extends CallOptions {
  glob?: string | undefined;
  depth?: number | undefined;
  /** The most entries to give. */
  limit?: number | undefined;
  /** `true` leaves out what `.gitignore` names, and `.git`. Default `false`. */
  ignore?: boolean | undefined;
}

/**
 * A folder's entries, saying whether it was cut.
 *
 * @example
 * const { entries } = await sandbox.files.list(".");
 */
export type FileListing = Truncation & {
  readonly entries: readonly FileEntry[];
  /** Files and folders that could not be read, so may be missing. */
  readonly skippedUnreadable: number;
  /** What `.gitignore` names, and `.git`, was left out: you asked for `ignore`. */
  readonly skippedIgnored: boolean;
};

/**
 * Options of `search`. Binary and ignored files are skipped.
 *
 * @example
 * await sandbox.files.search("TODO", { path: "src", literal: true });
 */
export interface SearchFilesOptions extends CallOptions {
  path: string;
  /** Match the query as plain text, not a regular expression. */
  literal?: boolean | undefined;
  ignoreCase?: boolean | undefined;
  glob?: string | undefined;
  /** Context lines before each match. */
  before?: number | undefined;
  /** Context lines after each match. */
  after?: number | undefined;
  /** The most matches to give. */
  limit?: number | undefined;
  /** `false` searches what `.gitignore` names, and `.git`, too. Default `true`. */
  ignore?: boolean | undefined;
}

/**
 * One line of a search answer. `isMatch` is false for context lines.
 *
 * @example
 * for (const m of result.matches) console.log(`${m.path}:${m.line}`);
 */
export interface SearchLine {
  /**
   * The folder you searched joined with the file's path under it, or the file
   * you searched: pass it back to `read` as it is.
   */
  readonly path: string;
  readonly line: number;
  readonly text: string;
  readonly isMatch: boolean;
}

/**
 * Matching lines, saying whether the search was cut.
 *
 * @example
 * const { matches } = await sandbox.files.search("TODO", { path: "." });
 */
export type SearchFilesResult = Truncation & {
  readonly matches: readonly SearchLine[];
  /** Files and folders that could not be read, so were not searched. */
  readonly skippedUnreadable: number;
  /**
   * What `.gitignore` names, and `.git`, was not searched. Pass `ignore: false`
   * to search it.
   */
  readonly skippedIgnored: boolean;
};

/**
 * The sandbox's files. A relative path starts at the sandbox's working folder.
 * Writes are atomic and create missing folders. A server failure can lose one
 * that was answered, even hours before: a snapshot or a download keeps it.
 * Paths show up in logs, so keep secrets out of them.
 *
 * A `write` or `delete` that may have been carried out, with no answer to say
 * so, throws `outcome_unknown`. Without a guard, doing a write of text or bytes,
 * or a delete, again ends the same way, so it is `retryable`. A guarded `write`
 * would be refused by the change the first one made, so `stat` or `read` first.
 * A `write` of a stream needs a new stream.
 *
 * A sandbox's disk is not a backup: if the server under it fails, files
 * written shortly before can be lost. Copy out what you need to keep
 * (`sandbox.download`, or push it to a repository), or take a snapshot.
 *
 * @example
 * await sandbox.files.write("/workspace/notes/a.txt", "hello");
 * const text = await sandbox.files.read("/workspace/notes/a.txt");
 */
export interface Files {
  /**
   * The file as UTF-8 text. A missing file throws `not_found`, never returns "".
   * Bytes that are not UTF-8 are replaced: use `readBytes` for those.
   */
  read(path: string, options?: ReadWholeFileOptions): Promise<string>;
  /**
   * The file's exact bytes. `read` and `readBytes` hold at most `maxBytes`:
   * `readStream` holds nothing.
   */
  readBytes(path: string, options?: ReadWholeFileOptions): Promise<Uint8Array>;
  /**
   * The file as a stream, for files too big to hold. Cancel it to stop.
   *
   * @example
   * for await (const chunk of await sandbox.files.readStream("big.bin")) {
   *   process.stdout.write(chunk);
   * }
   */
  readStream(
    path: string,
    options?: ReadFileOptions,
  ): Promise<ReadableStream<Uint8Array>>;
  /**
   * Replace the file's whole content.
   *
   * A `ReadableStream` is sent as it is read and never held whole. It is sent
   * once: the call takes it, closes it however the call ends, and does not
   * retry. When the stream fails, its own error is thrown and the file is as
   * it was. When the error says "Nothing was written", that is so too. When
   * the answer is lost instead, `outcome_unknown` is thrown, with or without a
   * guard.
   */
  write(
    path: string,
    data: string | Uint8Array | ReadableStream<Uint8Array>,
    options?: WriteFileOptions,
  ): Promise<TaggedFileStat>;
  /**
   * `null` when the path does not exist. `etag: true` adds the `etag`, a hash of
   * the whole file, so that call takes longer the bigger the file is.
   */
  stat(
    path: string,
    options: CallOptions & { etag: true },
  ): Promise<TaggedFileStat | null>;
  stat(
    path: string,
    options?: CallOptions & { etag?: boolean | undefined },
  ): Promise<FileStat | null>;
  /** A folder's entries. */
  list(path: string, options?: ListFilesOptions): Promise<FileListing>;
  /** Search inside files. */
  search(
    query: string,
    options: SearchFilesOptions,
  ): Promise<SearchFilesResult>;
  /** A missing path is not an error. A folder that isn't empty needs `recursive`. */
  delete(
    path: string,
    options?: CallOptions & { recursive?: boolean | undefined },
  ): Promise<void>;
}
