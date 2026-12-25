// The key secrets are encrypted to, the workspace they are sealed for, and the
// check that neither has been swapped.
//
// With `nodeKey`, only that key is used, and the workspace is checked only
// against `tenantId`. Without it, the whole key and the workspace seen first for
// an API address and `tenantId` are remembered in a file, and another of either
// is refused. Where no file can be kept, they are remembered by this client
// only: nothing checks the first answer.
import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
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

/** What is remembered: the whole key and the workspace it was offered for. */
interface Pin {
  readonly publicKey: string;
  readonly tenantId: string;
}

function samePin(a: Pin, b: Pin): boolean {
  return a.publicKey === b.publicKey && a.tenantId === b.tenantId;
}

function changed(
  expected: { publicKey: string; tenantId: string | undefined },
  offered: Pin,
  named: boolean,
): BeyondError {
  const key = expected.publicKey !== offered.publicKey;
  const workspace = expected.tenantId !== undefined
    && expected.tenantId !== offered.tenantId;
  const what = key && workspace
    ? "offers a different encryption key, for a different workspace,"
    : key
    ? "offers a different encryption key"
    : "answers for a different workspace";
  const first = workspace && !named
    ? "If you use more than one workspace, pass tenantId: each then has its own remembered key. "
    : "";
  return failWith(
    "node_key_changed",
    `${first}The API ${what} from what was expected, so nothing was sealed or sent. If you expected this, pass the new key as nodeKey, or acceptNewNodeKey to replace a remembered one. If not, someone may be redirecting your secrets.`,
    {
      expectedKey: expected.publicKey,
      offeredKey: offered.publicKey,
      expectedTenantId: expected.tenantId,
      offeredTenantId: offered.tenantId,
    },
  );
}

function failedWith(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** One file per API address and `tenantId`. */
async function pinPath(
  address: string,
  tenantId: string | undefined,
): Promise<string | undefined> {
  let home: string;
  try {
    home = homedir();
  } catch {
    return undefined;
  }
  if (!isAbsolute(home)) return undefined;
  // A home that is not a directory, such as `/dev/null`, is no home. Any other
  // trouble with it shows when the file is looked for.
  const facts = await stat(home).catch(() => undefined);
  if (facts !== undefined && !facts.isDirectory()) return undefined;
  const name = createHash("sha256")
    .update(JSON.stringify([address, tenantId ?? null])).digest("hex");
  return join(home, ".beyond", "node-keys", name);
}

function untrusted(path: string, why: string, cause?: unknown): BeyondError {
  return new BeyondError(
    "bad_input",
    `The remembered encryption key in ${path} ${why}. Fix or delete that file, or pass nodeKey.`,
    { cause },
  );
}

function pinIn(content: string): Pin | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return undefined;
  }
  const fields = record(parsed);
  const publicKey = text(fields["publicKey"]);
  const tenantId = text(fields["tenantId"]);
  return publicKey !== undefined && publicKeyBytes(publicKey) !== undefined
      && tenantId
    ? { publicKey, tenantId }
    : undefined;
}

/**
 * What is remembered, or nothing when there is no such file. Anything else that
 * keeps it from being read or trusted is an error, never "nothing".
 */
async function remembered(path: string): Promise<Pin | undefined> {
  let isLink: boolean;
  try {
    // Not `stat`: a link that leads nowhere is there.
    isLink = (await lstat(path)).isSymbolicLink();
  } catch (error) {
    if (failedWith(error, "ENOENT")) return undefined;
    throw untrusted(path, "cannot be looked at", error);
  }
  // Whoever placed a link chose which file is read: none is followed.
  if (isLink) throw untrusted(path, "cannot be read");
  let facts;
  let content: string;
  try {
    facts = await stat(path);
    content = await readFile(path, "utf8");
  } catch (error) {
    throw untrusted(path, "cannot be read", error);
  }
  const uid = process.getuid?.();
  if (uid !== undefined && (facts.uid !== uid || (facts.mode & 0o022) !== 0)) {
    throw untrusted(path, "can be changed by another user");
  }
  const pin = pinIn(content);
  if (pin === undefined) throw untrusted(path, "is damaged");
  return pin;
}

/**
 * Saves a pin, appearing whole or not at all. Returns what the file holds
 * afterwards: another process may have been first. `undefined`: not saved.
 */
async function remember(
  path: string,
  pin: Pin,
  replace: boolean,
): Promise<Pin | undefined> {
  const draft = `${path}.${randomUUID()}`;
  const content = `${JSON.stringify(pin)}\n`;
  const created = { mode: 0o600, flag: "wx" } as const;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(draft, content, created);
    if (replace) {
      await rename(draft, path);
    } else {
      // A file system without hard links still refuses a second creation.
      await link(draft, path).catch(async (error: unknown) => {
        if (failedWith(error, "EEXIST")) throw error;
        await writeFile(path, content, created);
      });
    }
    return pin;
  } catch (error) {
    if (!failedWith(error, "EEXIST")) return undefined;
    const theirs = await remembered(path);
    if (theirs === undefined) {
      throw untrusted(
        path,
        "could not be saved, yet something is there",
        error,
      );
    }
    return theirs;
  } finally {
    await rm(draft, { force: true }).catch(() => {});
  }
}

export class NodeKeys {
  readonly #http: Http;
  readonly #options: PinOptions;
  /** What this client accepted, for where no file can be kept. */
  #seen: Pin | undefined;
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
    const pin = { publicKey: offered, tenantId };
    if (expected === undefined) await this.#check(pin);
    else if (offered !== expected) {
      throw changed(
        { publicKey: expected, tenantId: workspace },
        pin,
        workspace !== undefined,
      );
    }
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

  async #check(offered: Pin): Promise<void> {
    const accept = this.#options.acceptNewNodeKey;
    const workspace = this.#http.tenantId;
    const path = await pinPath(this.#http.address, workspace);
    let known = path === undefined ? undefined : await remembered(path);
    if (path !== undefined && !(known && samePin(known, offered))) {
      if (known === undefined && this.#seen === undefined) {
        known = await remember(path, offered, false);
      } else if (accept) {
        known = await remember(path, offered, true);
      }
    }
    known ??= this.#seen;
    if (known !== undefined && !samePin(known, offered) && !accept) {
      throw changed(known, offered, workspace !== undefined);
    }
    this.#seen = offered;
  }
}
