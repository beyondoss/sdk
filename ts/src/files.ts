import type { CallOptions } from "./common.js";

export type { Transfer, UploadOptions } from "@beyond.dev/execd";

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
  /** Changes on every write, even of the same bytes. Pass to `write` as `ifUnchanged`. */
  readonly etag: string;
  readonly writable: boolean;
  readonly symlink?: string;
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
 * Guards against overwriting someone else's change: at most one of the two.
 * `precondition_failed` is thrown and nothing is written.
 *
 * @example
 * const before = await sandbox.files.stat("config.json");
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
  readonly path: string;
  readonly kind: "file" | "directory" | "other";
  readonly size: number;
  readonly symlink?: string;
}

/**
 * Options of `list`. Ignored files (`.gitignore`) and `.git` are skipped.
 *
 * @example
 * await sandbox.files.list("src", { glob: "*.ts", depth: 3 });
 */
export interface ListFilesOptions extends CallOptions {
  glob?: string | undefined;
  depth?: number | undefined;
  /** 1 to 10,000. Default 1,000. */
  limit?: number | undefined;
}

/**
 * A folder's entries, saying whether it was cut.
 *
 * @example
 * const { entries } = await sandbox.files.list(".");
 */
export type FileListing = Truncation & {
  readonly entries: readonly FileEntry[];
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
  /** Default 100. */
  limit?: number | undefined;
}

/**
 * One line of a search answer. `isMatch` is false for context lines.
 *
 * @example
 * for (const m of result.matches) console.log(`${m.path}:${m.line}`);
 */
export interface SearchLine {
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
};

/**
 * The sandbox's file API, not `engine.files` (which runs shell commands, and
 * whose `read` gives bytes). `delete` and `etag` need an engine release.
 * Writes are atomic and create missing folders, but are
 * not flushed to storage: a server failure can lose a write that was answered.
 * Paths show up in logs, so keep secrets out of them.
 *
 * @example
 * await sandbox.files.write("/workspace/notes/a.txt", "hello");
 * const text = await sandbox.files.read("/workspace/notes/a.txt");
 */
export interface Files {
  /** The file as UTF-8 text. A missing file throws `not_found`, never returns "". */
  read(path: string, options?: ReadFileOptions): Promise<string>;
  /** The file's exact bytes. */
  readBytes(path: string, options?: ReadFileOptions): Promise<Uint8Array>;
  /** The file as a stream, for files too big to hold. */
  readStream(
    path: string,
    options?: ReadFileOptions,
  ): Promise<ReadableStream<Uint8Array>>;
  write(
    path: string,
    data: string | Uint8Array | ReadableStream<Uint8Array>,
    options?: WriteFileOptions,
  ): Promise<FileStat>;
  /** `null` when the path does not exist. */
  stat(path: string, options?: CallOptions): Promise<FileStat | null>;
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
