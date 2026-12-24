// What a test has made, read off its own traffic. Every client of a test sends
// through `watch`, so nothing has to be registered by hand: what the API says
// it made goes on the test's cleanup stack, and more sandboxes than the test
// declared is a failure.
import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import type { PerMinute } from "./admission.ts";
import { eventually } from "./eventually.ts";
import { LONGEST_TTL_SECONDS, PREFIX, TEST_LABEL } from "./names.ts";

export interface Rates {
  readonly creates: PerMinute;
  readonly snapshots: PerMinute;
}

/** The sandboxes of one create or fork, known by its idempotency key. */
interface Claim {
  asked: number;
  ids: string[];
}

interface Call {
  readonly method: string;
  readonly path: string;
  readonly key: string;
  readonly body: object;
  readonly signal: AbortSignal | undefined;
  /** To a sandbox, which is never sent the API key. */
  readonly guest: boolean;
}

export function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null
    ? new Map<string, unknown>(Object.entries(value)).get(name)
    : undefined;
}

function textField(value: unknown, name: string): string {
  const found = field(value, name);
  if (typeof found !== "string") {
    throw new Error(`The answer has no "${name}" to clean up by.`);
  }
  return found;
}

function callOf(
  input: string | URL | Request,
  init: RequestInit | undefined,
): Call {
  const url = new URL(input instanceof Request ? input.url : input);
  const body: unknown = typeof init?.body === "string"
    ? JSON.parse(init.body)
    : {};
  return {
    method: init?.method ?? "GET",
    path: url.pathname,
    key: new Headers(init?.headers).get("idempotency-key") ?? "",
    body: typeof body === "object" && body !== null ? body : {},
    signal: init?.signal ?? undefined,
    guest: !new Headers(init?.headers).has("x-api-key"),
  };
}

export class Ledger {
  /** Every request of this test, as `METHOD /path`. */
  readonly requests: string[] = [];
  /**
   * The ones answered, redirects aside: what coverage counts. A call to a
   * sandbox starts with `guest `.
   */
  readonly answered: string[] = [];
  /** Rules the test broke. It fails even if it swallowed the error. */
  readonly broken: string[] = [];
  readonly failedCleanups: unknown[] = [];
  readonly #test: string;
  readonly #declared: number;
  readonly #stack: AsyncDisposableStack;
  readonly #rates: Rates;
  readonly #claims = new Map<string, Claim>();
  /** Cleanup's own door: not watched, so it counts for nothing. */
  readonly #janitor: Beyond;
  readonly #groups = new Set<string>();
  /** A snapshot was asked for, and its answer never came. */
  #lostSnapshot = false;
  readonly #sources = new Set<string>();
  /** Names a build or a snapshot was asked to go under, and templates seen. */
  readonly #named = new Set<string>();
  readonly #templates = new Set<string>();
  /** Names a volume was asked to have: its own, a mount's or a rename's. */
  readonly #volumes = new Set<string>();

  constructor(
    test: string,
    declared: number,
    stack: AsyncDisposableStack,
    rates: Rates,
    janitor: Beyond,
  ) {
    this.#test = test;
    this.#declared = declared;
    this.#stack = stack;
    this.#rates = rates;
    this.#janitor = janitor;
    // Added first, so it runs last: what was made with no answer to show it.
    this.defer(() => this.#sweepOwn());
  }

  /** Undone in reverse order. A failure is kept and the rest still run. */
  defer(cleanup: () => unknown): void {
    this.#stack.defer(async () => {
      try {
        await cleanup();
      } catch (error) {
        this.failedCleanups.push(error);
      }
    });
  }

  watch(send: typeof fetch): typeof fetch {
    return async (input, init) => {
      const call = callOf(input, init);
      this.requests.push(`${call.method} ${call.path}`);
      await this.#before(call);
      let response: Response;
      try {
        response = await send(input, init);
      } catch (error) {
        this.#maybeLost(call);
        throw error;
      }
      if (response.status >= 500) this.#maybeLost(call);
      if (response.status < 300 || response.status >= 400) {
        const where = call.guest ? "guest " : "";
        this.answered.push(`${where}${call.method} ${call.path}`);
      }
      await this.#after(call, response);
      return response;
    };
  }

  #maybeLost({ method, path }: Call): void {
    if (method === "POST" && path.endsWith("/v1/snapshots")) {
      this.#lostSnapshot = true;
    }
  }

  #refuse(why: string): never {
    this.broken.push(why);
    throw new Error(why);
  }

  /** Refuses, before it is sent, what could be left behind or go unnoticed. */
  async #before({ method, path, key, body, signal }: Call): Promise<void> {
    const forked = /\/v1\/sandboxes\/[^/]+\/fork$/.test(path);
    const created = path.endsWith("/v1/sandboxes");
    if (method === "POST" && (created || forked)) {
      const ttl = field(body, "ttl_seconds");
      // A fork without one gets the platform's 20 minutes: still short.
      if (
        !(forked && ttl === undefined)
        && (typeof ttl !== "number" || ttl > LONGEST_TTL_SECONDS)
      ) {
        this.#refuse(
          `A sandbox needs ttlSeconds of at most ${LONGEST_TTL_SECONDS}. Spread \`owned\` into the options.`,
        );
      }
      // A fork inherits its source's labels.
      if (
        created && field(field(body, "labels"), TEST_LABEL) !== this.#test
      ) this.#refuse("A sandbox needs this test's labels. Spread `owned`.");
      const count = field(body, "count");
      const asked = typeof count === "number" ? count : 1;
      const mounts = field(body, "volumes");
      for (const mount of Array.isArray(mounts) ? mounts : []) {
        const named = field(mount, "name");
        if (named !== undefined) this.#volumeName(named);
      }
      this.#claim(key, asked);
      await this.#rates.creates.take(asked, signal);
    }
    if (
      (method === "POST" && path.endsWith("/v1/volumes"))
      || (method === "PATCH" && /\/v1\/volumes\/[^/]+$/.test(path))
    ) this.#volumeName(field(body, "name"));
    if (method === "POST" && path.endsWith("/v1/builds")) {
      this.#ownName(field(body, "template"), "A build's template");
    }
    if (method === "POST" && path.endsWith("/v1/snapshots")) {
      // A nameless one is allowed, to be named later. The test's cleanup has
      // it by ID; only a run killed before that leaves it.
      const template = field(body, "template");
      if (template !== undefined) this.#ownName(template, "A template");
      this.#sources.add(textField(body, "sandbox_id"));
      await this.#rates.snapshots.take(1, signal);
    }
    if (method === "PATCH" && /\/v1\/snapshots\/[^/]+$/.test(path)) {
      const template = field(body, "template");
      if (template !== undefined) this.#ownName(template, "A template");
    }
    const group = /\/env-groups\/([^/]+)/.exec(path)?.[1];
    if ((method === "PUT" || method === "PATCH") && group !== undefined) {
      this.#ownName(group, "A group");
    }
  }

  #ownName(name: unknown, what: string): void {
    const own = this.#marked(name, what);
    if (what !== "A group") this.#named.add(own);
  }

  /** Noted before it is sent, so a lost answer is swept too. */
  #volumeName(name: unknown): void {
    this.#volumes.add(this.#marked(name, "A volume"));
  }

  #marked(name: unknown, what: string): string {
    if (typeof name !== "string" || !name.startsWith(PREFIX)) {
      this.#refuse(`${what} needs a name from \`name("…")\`, to be found.`);
    }
    return name;
  }

  #claim(key: string, asked: number): void {
    // The same key again is the same sandboxes again.
    if (this.#claims.has(key)) return;
    let held = 0;
    for (const claim of this.#claims.values()) {
      held += claim.ids.length || claim.asked;
    }
    if (held + asked > this.#declared) {
      this.#refuse(
        `The test declared ${this.#declared} sandboxes and asked for ${
          held + asked
        }. Raise \`sandboxes\`.`,
      );
    }
    this.#claims.set(key, { asked, ids: [] });
  }

  async #after(call: Call, response: Response): Promise<void> {
    const { method, path, key } = call;
    const claim = this.#claims.get(key);
    const forked = /\/v1\/sandboxes\/[^/]+\/fork$/.test(path);
    if (
      method === "POST" && (forked || path.endsWith("/v1/sandboxes"))
      && claim !== undefined
    ) {
      if (!response.ok) {
        // A refusal made nothing. A 5xx may have: it stays, to be looked for.
        if (claim.ids.length === 0 && response.status < 500) {
          this.#claims.delete(key);
        }
        return;
      }
      const wire: unknown = await response.clone().json();
      const children: unknown = forked ? field(wire, "sandboxes") : [wire];
      if (!Array.isArray(children)) {
        throw new Error("A fork named no children.");
      }
      for (const child of children) {
        const id = textField(child, "id");
        if (claim.ids.includes(id)) continue;
        claim.ids.push(id);
        this.defer(() => this.#deleteSandbox(id));
      }
      return;
    }
    const sandbox = /\/v1\/sandboxes\/([^/]+)$/.exec(path)?.[1];
    if (method === "DELETE" && sandbox !== undefined) {
      if (response.ok || response.status === 404) this.#release(sandbox);
      return;
    }
    if (!response.ok) return;
    if (method === "POST" && path.endsWith("/v1/snapshots")) {
      const wire: unknown = await response.clone().json();
      const id = textField(wire, "id");
      this.#template(field(wire, "template_id"));
      this.defer(() => this.#deleteSnapshot(id));
      return;
    }
    if (
      (method === "POST" && path.endsWith("/v1/builds"))
      || (method === "PATCH" && /\/v1\/snapshots\/[^/]+$/.test(path))
    ) {
      this.#template(field(await response.clone().json(), "template_id"));
      return;
    }
    const group = /\/v1\/apps\/([^/]+)\/env-groups\/([^/]+)/.exec(path);
    if ((method === "PUT" || method === "PATCH") && group !== null) {
      const [, appId = "", name = ""] = group;
      const id = `${appId}/${name}`;
      if (this.#groups.has(id)) return;
      this.#groups.add(id);
      this.defer(() => deleteGroup(this.#janitor, appId, name));
    }
  }

  /** A template goes with all it holds, after what was made from it. */
  #template(id: unknown): void {
    if (typeof id !== "string" || this.#templates.has(id)) return;
    this.#templates.add(id);
    this.defer(() => deleteTemplate(this.#janitor, id));
  }

  #release(id: string): void {
    for (const [key, claim] of this.#claims) {
      if (!claim.ids.includes(id)) continue;
      claim.ids = claim.ids.filter((other) => other !== id);
      if (claim.ids.length === 0) this.#claims.delete(key);
    }
  }

  async #deleteSandbox(id: string): Promise<void> {
    const live = [...this.#claims.values()].some((c) => c.ids.includes(id));
    if (!live) return;
    await deleteSandbox(this.#janitor, id);
    this.#release(id);
  }

  async #deleteSnapshot(id: string): Promise<void> {
    await deleteSnapshot(this.#janitor, id);
  }

  /** A create or snapshot whose answer never arrived is found by its marks. */
  async #sweepOwn(): Promise<void> {
    if (this.#claims.size > 0) {
      const labels = { [TEST_LABEL]: this.#test };
      for await (const s of this.#janitor.sandboxes.list({ labels })) {
        await deleteSandbox(this.#janitor, s.id);
      }
    }
    for (const name of this.#named) {
      for await (const t of this.#janitor.templates.list({ search: name })) {
        // A search also finds names that only contain this one.
        if (t.name === name) await deleteTemplate(this.#janitor, t.id);
      }
    }
    // After the sandboxes, which hold them. An unnamed copy goes with its own.
    for (const name of this.#volumes) {
      for await (const v of this.#janitor.volumes.list({ name })) {
        await deleteVolume(this.#janitor, v.id);
      }
    }
    if (!this.#lostSnapshot) return;
    for (const sandboxId of this.#sources) {
      for await (const s of this.#janitor.snapshots.list({ sandboxId })) {
        // The source is this test's own sandbox, so its snapshots are too.
        await deleteSnapshot(this.#janitor, s.id);
      }
    }
  }
}

/**
 * After it has started: a delete sent while a sandbox is still starting can
 * leave it in `deleting` for good.
 */
export async function deleteSandbox(beyond: Beyond, id: string): Promise<void> {
  try {
    await beyond.sandboxes.connect(id);
    await beyond.api.DELETE("/v1/sandboxes/{sandbox_id}", {
      params: { path: { sandbox_id: id } },
    });
  } catch (error) {
    if (!isBeyondError(error, "not_found")) throw error;
  }
}

/** Its tags go first. Sandboxes made from it take a moment to be gone. */
export async function deleteSnapshot(
  beyond: Beyond,
  id: string,
): Promise<void> {
  await eventually(async () => {
    try {
      const snapshot = await beyond.snapshots.get(id);
      if (snapshot.tags.length > 0) await snapshot.setTags([]);
      await snapshot.delete();
    } catch (error) {
      if (!isBeyondError(error, "not_found")) throw error;
    }
  }, { within: 90_000, every: 1000 });
}

/** The sandbox that had it takes a moment to be gone. */
export async function deleteVolume(beyond: Beyond, id: string): Promise<void> {
  await eventually(() => beyond.volumes.delete(id), {
    within: 90_000,
    every: 1000,
  });
}

/** A running build is stopped first; sandboxes made from it take a moment. */
export async function deleteTemplate(
  beyond: Beyond,
  id: string,
): Promise<void> {
  await eventually(async () => {
    try {
      for await (const build of beyond.builds.list(id)) {
        if (build.state.status === "building") await build.delete();
      }
      await beyond.templates.delete(id);
    } catch (error) {
      if (!isBeyondError(error, "not_found")) throw error;
    }
  }, { within: 90_000, every: 1000 });
}

/** A group cannot go while a sandbox that uses it is still there. */
export async function deleteGroup(
  beyond: Beyond,
  appId: string,
  name: string,
): Promise<void> {
  await eventually(async () => {
    try {
      await beyond.envGroups.delete(name, { appId });
    } catch (error) {
      if (!isBeyondError(error, "not_found")) throw error;
    }
  }, { within: 90_000, every: 1000 });
}
