// A folder copied to this machine is filled out of sight, then moved into
// place: a copy that fails leaves nothing of itself behind.
import { randomUUID } from "node:crypto";
import { type Stats } from "node:fs";
import {
  access,
  chmod,
  constants,
  lstat,
  mkdir,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  utimes,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { BeyondError } from "../errors.js";
import { hinted } from "./fail.js";

/** A folder on its way into its place on this machine. */
export interface StagedFolder {
  /** Where to put what is to arrive. Nothing is there yet. */
  readonly path: string;
  /**
   * Move what arrived into place. A folder not there yet appears whole. Into one
   * that is, each file appears whole and what else it holds stays. What would
   * be refused is refused before anything moves.
   */
  commit(): Promise<void>;
  /** Remove whatever did not reach its place. Safe after `commit`. */
  discard(): Promise<void>;
}

export async function stageFolder(target: string): Promise<StagedFolder> {
  const existing = await found(stat(target));
  if (existing !== undefined && !existing.isDirectory()) {
    throw notAFolder(target);
  }
  // Inside a folder that is there, which may be a mount or have a parent this
  // program cannot write. Else beside where it will be.
  const parent = existing === undefined ? dirname(resolve(target)) : target;
  const firstMade = existing === undefined
    ? await mkdir(parent, { recursive: true })
    : undefined;
  const path = join(parent, `.download-${randomUUID()}`);
  let committed = false;
  return {
    path,
    async commit() {
      if ((await found(stat(target)))?.isDirectory() === true) {
        await merge(path, target);
      } else {
        await rename(path, target);
      }
      committed = true;
    },
    async discard() {
      await remove(path);
      if (!committed && firstMade !== undefined) {
        await removeEmpty(parent, firstMade);
      }
    },
  };
}

function notAFolder(path: string): BeyondError {
  return hinted(
    new BeyondError("not_a_directory", `${path} is not a folder.`),
    `Check ${path} on this machine: a folder is copied into a folder.`,
  );
}

/** What a `stat` found, or `undefined` if nothing is there. */
async function found(looked: Promise<Stats>): Promise<Stats | undefined> {
  try {
    return await looked;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/** A name under `folder`, byte for byte: it need not be UTF-8. */
function child(folder: Buffer, name: Buffer): Buffer {
  return Buffer.concat([folder, Buffer.from("/"), name]);
}

interface Move {
  readonly from: Buffer;
  readonly to: Buffer;
  /** The mode of a folder: it must be writable while it is moved. */
  readonly folderMode: number | undefined;
  /** A file or link stands at `to`, where a folder cannot be renamed onto it. */
  readonly replaces: boolean;
}

/** A folder in both places, given what arrived's mode and time once filled. */
interface Merged {
  readonly path: Buffer;
  readonly mode: number;
  readonly modifiedAt: Date;
}

interface Plan {
  readonly device: number;
  readonly moves: Move[];
  readonly merged: Merged[];
}

async function merge(staged: string, target: string): Promise<void> {
  const plan: Plan = {
    device: (await lstat(staged)).dev,
    moves: [],
    merged: [],
  };
  // All of it is looked at before any of it moves.
  await look(Buffer.from(staged), Buffer.from(target), plan);
  for (const { from, to, folderMode, replaces } of plan.moves) {
    if (folderMode === undefined) {
      await rename(from, to);
      continue;
    }
    if (replaces) await unlink(to);
    await chmod(from, folderMode | 0o200);
    await rename(from, to);
    await chmod(to, folderMode);
  }
  // Deepest first: a parent's mode may close it.
  for (const { path, mode, modifiedAt } of plan.merged.toReversed()) {
    await chmod(path, mode);
    await utimes(path, modifiedAt, modifiedAt);
  }
}

async function look(from: Buffer, into: Buffer, plan: Plan): Promise<void> {
  const names = await readdir(from, { encoding: "buffer" });
  for (const name of names) {
    const source = child(from, name);
    const to = child(into, name);
    const arriving = await lstat(source);
    const there = await found(lstat(to));
    const mode = arriving.mode & 0o777;
    if (arriving.isDirectory() && there?.isDirectory() === true) {
      plan.merged.push({ path: to, mode, modifiedAt: arriving.mtime });
      // Opened so that what is in it can be moved out.
      await chmod(source, mode | 0o700);
      await look(source, to, plan);
      continue;
    }
    if (there?.isDirectory() === true) {
      throw hinted(
        new BeyondError(
          "is_directory",
          `${to.toString()} is a folder, and a file or link is to land there. Nothing was changed.`,
        ),
        "Move that folder away on this machine, or download somewhere else.",
      );
    }
    await access(into, constants.W_OK | constants.X_OK);
    if ((await lstat(into)).dev !== plan.device) {
      throw hinted(
        new BeyondError(
          "io",
          `${into.toString()} is on another filesystem, so nothing can be moved into it. Nothing was changed.`,
        ),
        "Download that folder of the sandbox straight into it.",
      );
    }
    plan.moves.push({
      from: source,
      to,
      folderMode: arriving.isDirectory() ? mode : undefined,
      replaces: there !== undefined,
    });
  }
}

/** Remove a tree this process made, whatever modes it was given. */
async function remove(path: string): Promise<void> {
  const forced = { recursive: true, force: true } as const;
  try {
    await rm(path, forced);
  } catch {
    // A folder without write permission keeps what is in it.
    await openUp(Buffer.from(path)).catch(() => {});
    // The first failure of the copy is the one to report.
    await rm(path, forced).catch(() => {});
  }
}

async function openUp(folder: Buffer): Promise<void> {
  await chmod(folder, 0o700);
  // Not `withFileTypes`: with it, Bun gives buffers and no types.
  for (const name of await readdir(folder, { encoding: "buffer" })) {
    const path = child(folder, name);
    if ((await lstat(path)).isDirectory()) await openUp(path);
  }
}

/** Remove the empty folders from `deepest` up to `highest`, both included. */
async function removeEmpty(deepest: string, highest: string): Promise<void> {
  for (let path = deepest;; path = dirname(path)) {
    // Not empty: someone else put something there, and it stays.
    const gone = await rmdir(path).then(() => true, () => false);
    if (!gone || path === highest) return;
  }
}
