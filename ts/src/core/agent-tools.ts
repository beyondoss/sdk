// The agent tools: thin mappings from a model's arguments to one call of the
// sandbox, with names, inputs and answers as the sandbox's MCP server has them.
// Every answer is bounded, and a failure is an answer.
import { isUtf8 } from "node:buffer";
import { posix } from "node:path";
import type { CallOptions } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type { Sandbox } from "../sandbox.js";
import type {
  AgentTool,
  AgentTools,
  AgentToolsOptions,
  EditFileInput,
  EditFileOutput,
  ExecInput,
  ExecOutput,
  FolderAgentTools,
  ListDirInput,
  ListDirOutput,
  ReadFileInput,
  ReadFileOutput,
  ReadOnlyAgentTools,
  SearchInput,
  SearchOutput,
  ToolFailure,
  WriteFileInput,
  WriteFileOutput,
} from "../tools.js";
import {
  type Field,
  type Fields,
  fits,
  flag,
  needed,
  optional,
  problem,
  schemaOf,
  text,
  variables,
  whole,
} from "./agent-fields.js";
import { checkOptions, type Keys } from "./options.js";
import { duration } from "./time.js";

/** `read_file`'s most, as the MCP server's default. */
const READ_MAX = 131_072;
/** A file `edit_file` reads whole, and the most `read_file` hashes. */
const WHOLE_MAX = 16 * 1024 * 1024;
/** Per stream of `exec`: this much of its start and of its end are kept. */
const HEAD = 16 * 1024;
const TAIL = 48 * 1024;
const DETAIL_MAX = 8 * 1024;
const LINE_MAX = 2000;
const HITS_MAX_BYTES = 128 * 1024;
const LIMIT_MAX = 1000;
const CONTEXT_MAX = 50;
const DEFAULT_TIMEOUT_MS = 120_000;

const optionKeys: Keys<AgentToolsOptions> = {
  readOnly: true,
  folder: true,
  timeoutMs: true,
};

/** A refusal the tools make themselves. */
class Refusal extends Error {
  readonly kind: string;
  constructor(kind: string, detail: string) {
    super(detail);
    this.kind = kind;
  }
}

function invalid(detail: string): never {
  throw new Refusal("invalid_request", detail);
}

function failure(kind: string, detail: string): ToolFailure {
  return { error: { kind, detail: detail.slice(0, DETAIL_MAX) } };
}

/** An SDK error as an answer. It carries no key or token. */
function answerFor(error: unknown): ToolFailure {
  if (error instanceof Refusal) return failure(error.kind, error.message);
  if (!isBeyondError(error)) throw error;
  switch (error.code) {
    case "command_timeout": {
      const tail = (error.stderr || error.stdout).slice(-4096);
      return failure(
        "timeout",
        `${error.message} Run something shorter.${
          tail ? ` The end of its output:\n${tail}` : ""
        }`,
      );
    }
    case "output_too_large":
      return failure(
        error.code,
        "The command ran and printed too much to return. Redirect its output to a file and read parts of that.",
      );
    case "precondition_failed":
      return failure(
        "conflict",
        "The file is not as expected, so nothing was written. Read it again.",
      );
    default:
      return failure(error.code, `${error.message} ${error.hint}`);
  }
}

interface Settings {
  readonly folder: string | undefined;
  readonly timeoutMs: number;
}

function tool<Input, Output extends object>(
  settings: Settings,
  name: string,
  description: string,
  fields: Fields<Input> & Readonly<Record<string, Field<unknown>>>,
  body: (input: Input, signal: AbortSignal) => Promise<Output>,
): AgentTool<Input, Output> {
  return Object.freeze({
    name,
    // A model has to know where it may go.
    description: settings.folder === undefined
      ? description
      : `${description} Only paths inside ${settings.folder} can be used; a relative path starts there.`,
    inputSchema: schemaOf(fields),
    async run(
      input: Input,
      options: CallOptions = {},
    ): Promise<Output | ToolFailure> {
      options.signal?.throwIfAborted();
      // A model sends what it likes, whatever the type says.
      const given: unknown = input;
      if (!fits(fields, given)) {
        return failure(
          "invalid_request",
          problem(fields, given) ?? "That input cannot be used.",
        );
      }
      // `exec` has the command's own limit, which also keeps its output.
      const late = name === "exec"
        ? undefined
        : AbortSignal.timeout(settings.timeoutMs);
      const signal = AbortSignal.any(
        [options.signal, late].filter((each) => each !== undefined),
      );
      try {
        return await body(given, signal);
      } catch (error) {
        options.signal?.throwIfAborted();
        if (late?.aborted === true) {
          return failure(
            "timeout",
            `No answer within ${settings.timeoutMs} ms. A change may or may not have been made: read before trying again.`,
          );
        }
        return answerFor(error);
      }
    },
  });
}

/**
 * The path to send. In a `folder`, it is inside it, and no part of it below the
 * folder is a symbolic link, which could lead anywhere.
 */
async function place(
  sandbox: Sandbox,
  { folder }: Settings,
  path: string,
  signal: AbortSignal,
): Promise<string> {
  if (path === "") invalid("path is empty.");
  if (folder === undefined) return path;
  const full = posix.resolve(folder, path);
  const below = posix.relative(folder, full);
  if (below === ".." || below.startsWith("../")) {
    throw new Refusal(
      "permission_denied",
      `Only paths inside ${folder} can be used.`,
    );
  }
  let at = folder;
  for (const part of below === "" ? [] : below.split("/")) {
    at = posix.join(at, part);
    const found = await sandbox.files.stat(at, { signal });
    if (found === null) break;
    if (found.symlink !== undefined) {
      throw new Refusal(
        "permission_denied",
        `${at} is a symbolic link, which is not followed here.`,
      );
    }
  }
  return full;
}

/**
 * A file's version as the MCP server gives it: the ETag without its quotes,
 * which a model has no reason to keep.
 */
const version = (etag: string) => etag.replaceAll("\"", "");
const etagOf = (given: string | undefined) =>
  given === undefined ? undefined : `"${version(given)}"`;

/** Bytes as an answer carries them: text when they are UTF-8. */
function encoded(
  bytes: Uint8Array,
): { encoding: "utf8" | "base64"; content: string } {
  const buffer = Buffer.from(bytes);
  return isUtf8(buffer)
    ? { encoding: "utf8", content: buffer.toString("utf8") }
    : { encoding: "base64", content: buffer.toString("base64") };
}

/** Where the character that `at` is inside of begins. */
function boundary(bytes: Uint8Array, at: number): number {
  let start = at;
  while (start > 0 && ((bytes[start] ?? 0) & 0xc0) === 0x80) start--;
  return start;
}

/** One stream of a command, its middle cut when it is long. */
function bounded(bytes: Uint8Array): {
  encoding: "utf8" | "base64";
  content: string;
  truncated: boolean;
} {
  if (bytes.length <= HEAD + TAIL) {
    return { ...encoded(bytes), truncated: false };
  }
  if (!isUtf8(bytes)) {
    return { ...encoded(bytes.subarray(0, TAIL)), truncated: true };
  }
  const head = boundary(bytes, HEAD);
  const tail = boundary(bytes, bytes.length - TAIL);
  const content = `${encoded(bytes.subarray(0, head)).content}\n[... ${
    tail - head
  } bytes cut ...]\n${encoded(bytes.subarray(tail)).content}`;
  return { encoding: "utf8", content, truncated: true };
}

function fromBase64(name: string, value: string): Buffer {
  const bytes = Buffer.from(value, "base64");
  const plain = value.replaceAll(/\s|=/g, "");
  if (bytes.toString("base64").replaceAll("=", "") !== plain) {
    invalid(`${name} is not base64.`);
  }
  return bytes;
}

function either<T>(
  one: T | undefined,
  other: T | undefined,
  names: string,
): T | undefined {
  if (one !== undefined && other !== undefined) {
    invalid(`Give only one of ${names}.`);
  }
  return one ?? other;
}

const execFields: Fields<ExecInput> = {
  command: needed(
    text,
    "The shell command line, run with `sh -c`: pipes, `&&` and redirects work.",
  ),
  cwd: optional(text, "Working directory."),
  timeout_ms: optional(whole(1), "Stop the command after this long."),
  stdin: optional(text, "Text for the command's standard input."),
  stdin_base64: optional(text, "Bytes for standard input, base64."),
  env: optional(variables, "Environment variables for this command only."),
};

const readFields: Fields<ReadFileInput> = {
  path: needed(text, "The file."),
  offset: optional(whole(0), "Byte to start at. Default 0."),
  max: optional(whole(1), `Most bytes to return, up to ${READ_MAX}.`),
  encoding: optional(text, "`utf8` (default) or `base64`."),
};

const writeFields: Fields<WriteFileInput> = {
  path: needed(text, "The file. Missing folders are made."),
  content: optional(text, "The new contents. Give this or content_base64."),
  content_base64: optional(text, "The new contents, base64."),
  create_only: optional(flag, "Write only if there is no file yet."),
  if_version: optional(
    text,
    "The `version` from read_file: write only if unchanged since.",
  ),
};

const editFields: Fields<EditFileInput> = {
  path: needed(text, "An existing UTF-8 text file."),
  old_str: needed(text, "The exact text to replace."),
  new_str: needed(text, "What to put in its place."),
  replace_all: optional(flag, "Replace every occurrence, not exactly one."),
};

const listFields: Fields<ListDirInput> = {
  path: needed(text, "The folder."),
  include_hidden: optional(flag, "Include names that start with a dot."),
  limit: optional(whole(1), `Most entries, up to ${LIMIT_MAX}.`),
};

const searchFields: Fields<SearchInput> = {
  pattern: needed(text, "A regular expression, or plain text with `literal`."),
  path: optional(text, "The folder or file to search."),
  context: optional(whole(0), "Lines of context before and after a match."),
  before: optional(whole(0), "Lines before a match; overrides context."),
  after: optional(whole(0), "Lines after a match; overrides context."),
  limit: optional(whole(1), `Most matches, up to ${LIMIT_MAX}. Default 100.`),
  literal: optional(flag, "Take pattern as plain text."),
  ignore_case: optional(flag, "Ignore case."),
  glob: optional(text, "Only files whose names match, such as `*.ts`."),
};

function all(sandbox: Sandbox, settings: Settings): AgentTools {
  const at = (path: string, signal: AbortSignal) =>
    place(sandbox, settings, path, signal);
  return {
    exec: tool<ExecInput, ExecOutput>(
      settings,
      "exec",
      "Run a shell command line in the sandbox and wait for it. Returns exit_code, stdout and stderr; a non-zero exit is a normal result. Programs left in the background are stopped when it ends.",
      execFields,
      async (input, signal) => {
        const stdin = either<string | Buffer>(
          input.stdin,
          input.stdin_base64 === undefined
            ? undefined
            : fromBase64("stdin_base64", input.stdin_base64),
          "stdin and stdin_base64",
        );
        const ran = await sandbox.shell(input.command, {
          signal,
          timeoutMs: Math.min(
            input.timeout_ms ?? settings.timeoutMs,
            settings.timeoutMs,
          ),
          ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
          ...(input.env === undefined ? {} : { env: input.env }),
          ...(stdin === undefined ? {} : { stdin }),
        });
        const out = bounded(ran.stdoutBytes);
        const err = bounded(ran.stderrBytes);
        return {
          exit_code: ran.exitCode,
          stdout: out.content,
          stdout_encoding: out.encoding,
          ...(out.truncated ? { stdout_truncated: true as const } : {}),
          stderr: err.content,
          stderr_encoding: err.encoding,
          ...(err.truncated ? { stderr_truncated: true as const } : {}),
          ...(ran.hint === undefined
            ? {}
            : {
              hint:
                "Programs left in the background were stopped when the command ended.",
            }),
        };
      },
    ),

    read_file: tool<ReadFileInput, ReadFileOutput>(
      settings,
      "read_file",
      "Read bytes of a file. If eof is false, call again with offset = next_offset. Pass version to write_file as if_version to replace the file safely.",
      readFields,
      async (input, signal) => {
        const { encoding } = input;
        if (
          encoding !== undefined && encoding !== "utf8" && encoding !== "base64"
        ) invalid("encoding must be \"utf8\" or \"base64\".");
        const path = await at(input.path, signal);
        const offset = input.offset ?? 0;
        const max = Math.min(input.max ?? READ_MAX, READ_MAX);
        const stat = await sandbox.files.stat(path, { signal });
        // Taken before the bytes: a change in between makes a write refuse.
        const tagged = stat?.kind === "file" && stat.size <= WHOLE_MAX
          ? await sandbox.files.stat(path, { etag: true, signal })
          : null;
        const read = await sandbox.files.readBytes(path, {
          offset,
          length: max + 1,
          signal,
        });
        const eof = read.length <= max;
        let bytes = read.subarray(0, max);
        // A page that ends inside a character gives that character up.
        if (!eof && encoding !== "base64") {
          const complete = bytes.subarray(0, boundary(read, max));
          if (complete.length > 0 && isUtf8(complete)) bytes = complete;
        }
        const body: Pick<ReadFileOutput, "encoding" | "content"> =
          encoding === "base64"
            ? {
              encoding: "base64",
              content: Buffer.from(bytes).toString("base64"),
            }
            : encoded(bytes);
        return {
          path,
          ...body,
          offset,
          bytes: bytes.length,
          next_offset: offset + bytes.length,
          eof,
          ...(tagged === null ? {} : { version: version(tagged.etag) }),
        };
      },
    ),

    write_file: tool<WriteFileInput, WriteFileOutput>(
      settings,
      "write_file",
      "Create or replace a file, atomically. Missing folders are made. For a partial change use edit_file.",
      writeFields,
      async (input, signal) => {
        const data = either<string | Buffer>(
          input.content,
          input.content_base64 === undefined
            ? undefined
            : fromBase64("content_base64", input.content_base64),
          "content and content_base64",
        );
        if (data === undefined) invalid("Give content or content_base64.");
        const ifUnchanged = etagOf(input.if_version);
        if (input.create_only === true && ifUnchanged !== undefined) {
          invalid("Give only one of create_only and if_version.");
        }
        const path = await at(input.path, signal);
        const written = await sandbox.files.write(
          path,
          data,
          input.create_only === true
            ? { createOnly: true, signal }
            : { ifUnchanged, signal },
        );
        return {
          path,
          bytes: Buffer.byteLength(data),
          version: version(written.etag),
        };
      },
    ),

    edit_file: tool<EditFileInput, EditFileOutput>(
      settings,
      "edit_file",
      "Replace old_str in an existing UTF-8 file of up to 16 MiB. old_str must occur exactly once, unless replace_all is true.",
      editFields,
      async (input, signal) => {
        if (input.old_str === "") invalid("old_str is empty.");
        const path = await at(input.path, signal);
        const stat = await sandbox.files.stat(path, { signal });
        if (stat !== null && stat.size > WHOLE_MAX) {
          throw new Refusal(
            "too_large",
            "The file is over 16 MiB. Change it with a command, or read and write parts.",
          );
        }
        const tagged = await sandbox.files.stat(path, { etag: true, signal });
        if (tagged === null) {
          throw new Refusal("not_found", `There is no file at ${path}.`);
        }
        const bytes = await sandbox.files.readBytes(path, { signal });
        if (!isUtf8(bytes)) invalid(`${path} is not UTF-8 text.`);
        const pieces = Buffer.from(bytes).toString("utf8").split(input.old_str);
        const found = pieces.length - 1;
        if (found === 0) invalid("old_str does not occur in the file.");
        if (found > 1 && input.replace_all !== true) {
          invalid(
            `old_str occurs ${found} times: add the text around it, or set replace_all.`,
          );
        }
        const next = pieces.join(input.new_str);
        await sandbox.files.write(path, next, {
          ifUnchanged: tagged.etag,
          signal,
        });
        return { path, replacements: found, bytes: Buffer.byteLength(next) };
      },
    ),

    list_dir: tool<ListDirInput, ListDirOutput>(
      settings,
      "list_dir",
      "List a folder: names, kinds (file, dir, other) and sizes, sorted by name. truncated says there were more.",
      listFields,
      async (input, signal) => {
        const path = await at(input.path, signal);
        const listing = await sandbox.files.list(path, {
          limit: 10_000,
          signal,
        });
        const shown = listing.entries
          .map((entry) => ({
            name: posix.basename(entry.path),
            kind: entry.kind === "directory" ? "dir" as const : entry.kind,
            size: entry.size,
          }))
          .filter((entry) =>
            input.include_hidden === true || !entry.name.startsWith(".")
          )
          .toSorted((a, b) => a.name < b.name ? -1 : 1);
        const limit = Math.min(input.limit ?? LIMIT_MAX, LIMIT_MAX);
        return {
          path,
          entries: shown.slice(0, limit),
          truncated: listing.truncated || shown.length > limit,
        };
      },
    ),

    search: tool<SearchInput, SearchOutput>(
      settings,
      "search",
      "Search file contents under a folder for a regular expression. Files that .gitignore names are skipped. A hit with is_match false is a line of context. truncated says there was more.",
      searchFields,
      async (input, signal) => {
        const path = await at(input.path ?? settings.folder ?? ".", signal);
        const context = (lines: number | undefined) =>
          Math.min(lines ?? input.context ?? 0, CONTEXT_MAX);
        const found = await sandbox.files.search(input.pattern, {
          path,
          literal: input.literal,
          ignoreCase: input.ignore_case,
          glob: input.glob,
          before: context(input.before),
          after: context(input.after),
          limit: Math.min(input.limit ?? 100, LIMIT_MAX),
          signal,
        });
        const hits: SearchOutput["hits"][number][] = [];
        let size = 0;
        let cut = false;
        for (const match of found.matches) {
          const line = match.text.slice(0, LINE_MAX);
          size += Buffer.byteLength(line) + Buffer.byteLength(match.path);
          if (size > HITS_MAX_BYTES) {
            cut = true;
            break;
          }
          cut ||= line.length < match.text.length;
          hits.push({
            path: match.path,
            line: match.line,
            text: line,
            is_match: match.isMatch,
          });
        }
        return { hits, truncated: found.truncated || cut };
      },
    ),
  };
}

/**
 * The tools for one sandbox: `exec`, `read_file`, `write_file`, `edit_file`,
 * `list_dir` and `search`, named and shaped as Beyond's sandbox MCP server has
 * them. They hand a model what is in the sandbox and nothing of yours: no API
 * key and no command token.
 *
 * @example
 * const tools = agentTools(sandbox);
 * await tools.write_file.run({ path: "/workspace/a.py", content: "print(1)" });
 * await tools.exec.run({ command: "python3 /workspace/a.py" });
 */
export function agentTools(
  sandbox: Sandbox,
  options: AgentToolsOptions & { readOnly: true },
): ReadOnlyAgentTools;
export function agentTools(
  sandbox: Sandbox,
  options: AgentToolsOptions & { folder: string; readOnly?: false | undefined },
): FolderAgentTools;
export function agentTools(
  sandbox: Sandbox,
  options?: AgentToolsOptions & {
    folder?: undefined;
    readOnly?: false | undefined;
  },
): AgentTools;
export function agentTools(
  sandbox: Sandbox,
  options: AgentToolsOptions,
): ReadOnlyAgentTools & Partial<AgentTools>;
export function agentTools(
  sandbox: Sandbox,
  options: AgentToolsOptions = {},
): ReadOnlyAgentTools & Partial<AgentTools> {
  checkOptions("agentTools()", options, optionKeys);
  const { readOnly, folder, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  if (readOnly !== undefined && typeof readOnly !== "boolean") {
    throw new BeyondError("bad_input", "readOnly must be true or false.");
  }
  if (
    folder !== undefined
    && (typeof folder !== "string" || !posix.isAbsolute(folder))
  ) {
    throw new BeyondError("bad_input", "folder must be an absolute path.");
  }
  duration("timeoutMs", timeoutMs);
  const settings: Settings = {
    folder: folder === undefined ? undefined : posix.resolve(folder),
    timeoutMs,
  };
  const tools = all(sandbox, settings);
  const { read_file, list_dir, search, write_file, edit_file } = tools;
  if (readOnly === true) return { read_file, list_dir, search };
  return settings.folder === undefined
    ? tools
    : { read_file, write_file, edit_file, list_dir, search };
}
