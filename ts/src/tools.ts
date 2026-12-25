/**
 * Ready-made tools for a model that works in a sandbox. An entry point of its
 * own, `@beyond.dev/sdk/tools`, so it costs nothing until you import it.
 *
 * ```ts
 * import { agentTools } from "@beyond.dev/sdk/tools";
 *
 * const tools = agentTools(sandbox);
 * const answer = await tools.exec.run({ command: "python3 --version" });
 * ```
 *
 * @packageDocumentation
 */
import type { CallOptions } from "./common.js";

export { agentTools } from "./core/agent-tools.js";

/**
 * A tool's input as JSON Schema, to hand to a model as it is.
 *
 * @example
 * console.log(JSON.stringify(agentTools(sandbox).exec.inputSchema));
 */
export type ToolSchema = {
  type: "object";
  properties: Record<string, ToolProperty>;
  required: string[];
  additionalProperties: false;
};

/**
 * One property of a {@link ToolSchema}.
 *
 * @example
 * const path = agentTools(sandbox).read_file.inputSchema.properties["path"];
 */
export type ToolProperty = {
  type: "string" | "integer" | "boolean" | "object";
  description: string;
  additionalProperties?: { type: "string" };
};

/**
 * What a tool answers when it could not do what was asked: a model reads it and
 * corrects itself. `kind` is an SDK error code (`not_found`, `paused`), or
 * `invalid_request`, `conflict` or `timeout`.
 *
 * @example
 * const answer = await agentTools(sandbox).read_file.run({ path: "nope" });
 * if ("error" in answer) console.log(answer.error.kind, answer.error.detail);
 */
export interface ToolFailure {
  readonly error: { readonly kind: string; readonly detail: string };
}

/**
 * One tool: what to tell a model about it, and how to run it.
 *
 * `run` checks its input, so a model's arguments can be handed to it as they
 * came: a mistake in them is answered as a {@link ToolFailure}, not thrown. It
 * throws only when your own `signal` aborts, or on a fault of the SDK.
 *
 * @example
 * // Any of them, by the name a model asked for.
 * const all: readonly AgentTool[] = Object.values(agentTools(sandbox));
 * const answer = await all.find((t) => t.name === "exec")?.run({ command: "ls" });
 */
export interface AgentTool<Input = unknown, Output extends object = object> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolSchema;
  /**
   * @example
   * await agentTools(sandbox).search.run({ pattern: "TODO", path: "/workspace" });
   */
  run(input: Input, options?: CallOptions): Promise<Output | ToolFailure>;
}

/** Input of `exec`. */
export interface ExecInput {
  /** A shell line, run with `sh -c`. */
  command: string;
  cwd?: string | undefined;
  /** Never more than the `timeoutMs` of {@link AgentToolsOptions}. */
  timeout_ms?: number | undefined;
  stdin?: string | undefined;
  stdin_base64?: string | undefined;
  env?: Readonly<Record<string, string>> | undefined;
}

/**
 * Output of `exec`. A long stream keeps its start and its end (binary output
 * only its start), and `stdout_truncated` or `stderr_truncated` is true.
 */
export interface ExecOutput {
  readonly exit_code: number;
  readonly stdout: string;
  readonly stdout_encoding: "utf8" | "base64";
  readonly stdout_truncated?: true;
  readonly stderr: string;
  readonly stderr_encoding: "utf8" | "base64";
  readonly stderr_truncated?: true;
  /** Set when the command left programs running, which were stopped. */
  readonly hint?: string;
}

/** Input of `read_file`. */
export interface ReadFileInput {
  path: string;
  offset?: number | undefined;
  /** Bytes. At most, and by default, 131072. */
  max?: number | undefined;
  /** `utf8` (default) gives base64 when the bytes are not UTF-8. */
  encoding?: string | undefined;
}

/** Output of `read_file`. */
export interface ReadFileOutput {
  readonly path: string;
  readonly encoding: "utf8" | "base64";
  readonly content: string;
  readonly offset: number;
  readonly bytes: number;
  readonly next_offset: number;
  /** False: there is more, from `next_offset`. */
  readonly eof: boolean;
  /** Pass to `write_file` as `if_version`. Absent for a file over 16 MiB. */
  readonly version?: string;
}

/** Input of `write_file`. */
export interface WriteFileInput {
  path: string;
  /** Text. Give this or `content_base64`. */
  content?: string | undefined;
  content_base64?: string | undefined;
  create_only?: boolean | undefined;
  /** The `version` from `read_file`: refuses if the file changed since. */
  if_version?: string | undefined;
}

/** Output of `write_file`. */
export interface WriteFileOutput {
  readonly path: string;
  readonly bytes: number;
  readonly version: string;
}

/** Input of `edit_file`. */
export interface EditFileInput {
  path: string;
  old_str: string;
  new_str: string;
  replace_all?: boolean | undefined;
}

/** Output of `edit_file`. */
export interface EditFileOutput {
  readonly path: string;
  readonly replacements: number;
  readonly bytes: number;
}

/** Input of `list_dir`. */
export interface ListDirInput {
  path: string;
  include_hidden?: boolean | undefined;
  /** At most, and by default, 1000. */
  limit?: number | undefined;
}

/** Output of `list_dir`. */
export interface ListDirOutput {
  readonly path: string;
  readonly entries: readonly {
    readonly name: string;
    readonly kind: "file" | "dir" | "other";
    readonly size: number;
  }[];
  readonly truncated: boolean;
}

/** Input of `search`. */
export interface SearchInput {
  /** A regular expression, or plain text with `literal`. */
  pattern: string;
  path?: string | undefined;
  context?: number | undefined;
  before?: number | undefined;
  after?: number | undefined;
  /** Matches. Default 100, at most 1000. */
  limit?: number | undefined;
  literal?: boolean | undefined;
  ignore_case?: boolean | undefined;
  glob?: string | undefined;
}

/** Output of `search`. */
export interface SearchOutput {
  readonly hits: readonly {
    readonly path: string;
    readonly line: number;
    /** At most 2,000 characters of the line. */
    readonly text: string;
    readonly is_match: boolean;
  }[];
  /** True when matches, or part of a long line, were left out. */
  readonly truncated: boolean;
}

/**
 * The tools of {@link agentTools}, by name.
 *
 * @example
 * const tools: AgentTools = agentTools(sandbox);
 */
export type AgentTools = {
  readonly exec: AgentTool<ExecInput, ExecOutput>;
  readonly read_file: AgentTool<ReadFileInput, ReadFileOutput>;
  readonly write_file: AgentTool<WriteFileInput, WriteFileOutput>;
  readonly edit_file: AgentTool<EditFileInput, EditFileOutput>;
  readonly list_dir: AgentTool<ListDirInput, ListDirOutput>;
  readonly search: AgentTool<SearchInput, SearchOutput>;
};

/**
 * The tools of `agentTools(sandbox, { readOnly: true })`.
 *
 * @example
 * const tools: ReadOnlyAgentTools = agentTools(sandbox, { readOnly: true });
 */
export type ReadOnlyAgentTools = Pick<
  AgentTools,
  "read_file" | "list_dir" | "search"
>;

/**
 * The tools of `agentTools(sandbox, { folder })`: no `exec`, since a command
 * is not held to a folder.
 *
 * @example
 * const tools: FolderAgentTools = agentTools(sandbox, { folder: "/workspace" });
 */
export type FolderAgentTools = Omit<AgentTools, "exec">;

/**
 * What a model may do. These limit what it can ask of the tools. They are not a
 * wall around programs already running in the sandbox.
 *
 * @example
 * agentTools(sandbox, { folder: "/workspace/app", readOnly: true });
 */
export interface AgentToolsOptions {
  /**
   * Only `read_file`, `list_dir` and `search`. They read anything in the
   * sandbox: give a `folder` too to hold them to it.
   */
  readOnly?: boolean | undefined;
  /**
   * An absolute path. The file tools refuse anything outside it, and any
   * symbolic link below it, and there is no `exec`. A relative path starts
   * here. A program in the sandbox that makes links while a tool runs can get
   * around this.
   */
  folder?: string | undefined;
  /**
   * The longest a tool call may take. A model's `timeout_ms` can only shorten
   * it. Default 120,000.
   */
  timeoutMs?: number | undefined;
}
