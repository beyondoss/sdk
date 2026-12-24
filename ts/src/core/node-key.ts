// The key secrets are encrypted to, and the check that it has not been swapped.
//
// With `nodeKey`, only that key is used. Without it, the whole key seen first
// for an API address is remembered in a file, and another one is refused. Where
// no file can be kept, the key is remembered by this client only: nothing checks
// the first one.
import { createHash, randomUUID } from "node:crypto";
import {
  link,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { BeyondError } from "../errors.js";
import { failWith } from "./fail.js";
import type { Http } from "./http.js";
import { record, text } from "./json.js";
import { keyIdOf, type NodeKey } from "./seal.js";
import { abortable } from "./time.js";

export interface PinOptions {
  readonly nodeKey: string | undefined;
  readonly acceptNewNodeKey: boolean;
}

/** The 32 bytes of an X25519 public key in standard base64, or nothing. */
function publicKeyBytes(base64: string): Buffer | undefined {
  const bytes = Buffer.from(base64, "base64");
  return bytes.length === 32 && bytes.toString("base64") === base64
    ? bytes
    : undefined;
}

function changed(expectedKey: string, offeredKey: string): BeyondError {
  return failWith(
    "node_key_changed",
    "The API offers a different encryption key from the one expected, so nothing was sealed or sent. If you expected a new key, pass it as nodeKey (or acceptNewNodeKey for a remembered one). If not, someone may be redirecting your secrets.",
    { expectedKey, offeredKey },
  );
}

function alreadyThere(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

/** One file per API address, so writers never rewrite each other's. */
function pinPath(address: string): string | undefined {
  let home: string;
  try {
    home = homedir();
  } catch {
    return undefined;
  }
  if (!isAbsolute(home)) return undefined;
  const name = createHash("sha256").update(address).digest("hex");
  return join(home, ".beyond", "node-keys", name);
}

/**
 * The remembered key, or nothing when no file is there. A file that is there
 * but cannot be trusted is an error, never "nothing".
 */
async function remembered(path: string): Promise<string | undefined> {
  let facts;
  try {
    facts = await stat(path);
  } catch {
    return undefined;
  }
  const refuse = (why: string) =>
    new BeyondError(
      "bad_input",
      `The remembered encryption key in ${path} ${why}. Fix or delete that file, or pass nodeKey.`,
    );
  const uid = process.getuid?.();
  if (uid !== undefined && (facts.uid !== uid || (facts.mode & 0o022) !== 0)) {
    throw refuse("can be changed by another user");
  }
  let content: string;
  try {
    content = await readFile(path, "utf8");
  } catch {
    throw refuse("cannot be read");
  }
  const key = content.trim();
  if (publicKeyBytes(key) === undefined) throw refuse("is damaged");
  return key;
}

/**
 * Saves a key, appearing whole or not at all. Returns what the file holds
 * afterwards: another process may have been first. `undefined`: not saved.
 */
async function remember(
  path: string,
  key: string,
  replace: boolean,
): Promise<string | undefined> {
  const draft = `${path}.${randomUUID()}`;
  const content = `${key}\n`;
  const created = { mode: 0o600, flag: "wx" } as const;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(draft, content, created);
    if (replace) {
      await rename(draft, path);
    } else {
      // A file system without hard links still refuses a second creation.
      await link(draft, path).catch(async (error: unknown) => {
        if (alreadyThere(error)) throw error;
        await writeFile(path, content, created);
      });
    }
    return key;
  } catch (error) {
    if (alreadyThere(error)) return await remembered(path);
    return undefined;
  } finally {
    await rm(draft, { force: true }).catch(() => {});
  }
}

export class NodeKeys {
  readonly #http: Http;
  readonly #options: PinOptions;
  /** What this client accepted, for where no file can be kept. */
  #seen: string | undefined;
  #key: Promise<NodeKey> | undefined;

  constructor(http: Http, options: PinOptions) {
    this.#http = http;
    this.#options = options;
  }

  /** The checked key. Fetched once, then kept until `forget()`. */
  async get(signal: AbortSignal | undefined): Promise<NodeKey> {
    this.#key ??= this.#fetch().catch((error: unknown) => {
      this.#key = undefined;
      throw error;
    });
    return await abortable(this.#key, signal);
  }

  /** The API said the key is stale: fetch it, and check it, again. */
  forget(): void {
    this.#key = undefined;
  }

  async #fetch(): Promise<NodeKey> {
    const expected = this.#expected();
    const answer = record(
      await this.#http.send({ method: "GET", path: "/v1/node-key" }),
    );
    const offered = text(answer["public_key"]) ?? "";
    const publicKey = publicKeyBytes(offered);
    const tenantId = text(answer["tenant_id"]);
    if (
      publicKey === undefined || !tenantId
      || await keyIdOf(publicKey) !== text(answer["key_id"])
    ) {
      throw new BeyondError(
        "protocol",
        "GET /v1/node-key did not answer with a key, its matching id and a workspace.",
      );
    }
    const workspace = this.#http.tenantId;
    if (workspace !== undefined && workspace !== tenantId) {
      throw new BeyondError(
        "protocol",
        "GET /v1/node-key answered for another workspace than tenantId, so nothing was sealed.",
      );
    }
    if (expected === undefined) await this.#check(offered);
    else if (offered !== expected) throw changed(expected, offered);
    return { publicKey, tenantId, keyId: await keyIdOf(publicKey) };
  }

  /** The key the caller named. Set but unusable is an error, not "none". */
  #expected(): string | undefined {
    const expected = this.#options.nodeKey;
    if (expected !== undefined && publicKeyBytes(expected) === undefined) {
      throw new BeyondError(
        "bad_input",
        "nodeKey (or BEYOND_NODE_KEY) is not a public key: use the whole public_key of GET /v1/node-key, base64.",
      );
    }
    return expected;
  }

  async #check(offered: string): Promise<void> {
    const accept = this.#options.acceptNewNodeKey;
    const path = pinPath(this.#http.address);
    let known = path === undefined ? undefined : await remembered(path);
    if (path !== undefined && known !== offered) {
      if (known === undefined && this.#seen === undefined) {
        known = await remember(path, offered, false);
      } else if (accept) {
        known = await remember(path, offered, true);
      }
    }
    known ??= this.#seen;
    if (known !== undefined && known !== offered && !accept) {
      throw changed(known, offered);
    }
    this.#seen = offered;
  }
}
