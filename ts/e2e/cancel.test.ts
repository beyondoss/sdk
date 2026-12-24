// Cancelling a create or a fork with your own signal leaves nothing behind.
import { type Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import {
  e2e,
  eventually,
  holdReply,
  intoSecond,
  proxy,
  type TestContext,
} from "./kit/index.ts";
import { field } from "./kit/ledger.ts";

const reason = new Error("stop");
const itsReason = (error: unknown) => error === reason;
const CREATE = /\/v1\/sandboxes$/;
const FORK = /\/fork$/;
/** Long enough to abort while the reply is on its way, within the SDK's bound. */
const HELD_MS = 4000;
const ABORT_AFTER_MS = 2000;

/** Nothing this test made is left, apart from `kept`. */
async function nothingLeft(t: TestContext, ...kept: string[]): Promise<void> {
  await eventually(async () => {
    const left: string[] = [];
    const found = t.beyond.sandboxes.list({ labels: t.owned.labels });
    for await (const { id, state } of found) {
      if (!kept.includes(id) && !/^delet(ing|ed)$/.test(state.status)) {
        left.push(`${id} ${state.status}`);
      }
    }
    assert.deepEqual(left, []);
  });
}

/** Aborts as soon as the API has answered a POST matching `path`. */
function abortOnAnswer(t: TestContext, path: RegExp) {
  const controller = new AbortController();
  const forked: string[] = [];
  const beyond = t.client({
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      const url = new URL(input instanceof Request ? input.url : input);
      if (init?.method === "POST" && path.test(url.pathname)) {
        const id = field(await response.clone().json(), "snapshot_id");
        if (typeof id === "string") forked.push(id);
        controller.abort(reason);
      }
      return response;
    },
  });
  return { beyond, signal: controller.signal, forked };
}

/** Aborts while the reply to a POST is still on its way. */
function abortInFlight(t: TestContext, path: RegExp) {
  const controller = new AbortController();
  const beyond = t.client({ fetch: holdReply(path, HELD_MS) });
  const later = () =>
    setTimeout(() => controller.abort(reason), ABORT_AFTER_MS);
  return { beyond, signal: controller.signal, later };
}

/** Aborts as the request leaves, and the API's reply to it is never heard. */
async function abortAndLose(t: TestContext, path: RegExp) {
  const controller = new AbortController();
  let lost = false;
  const cutting = await proxy((request) => {
    if (lost || request.method !== "POST" || !path.test(request.path)) {
      return "pass";
    }
    lost = true;
    controller.abort(reason);
    return "lose-reply";
  });
  const beyond: Beyond = t.client({ baseUrl: cutting.url, maxRetries: 0 });
  const repeats = () =>
    cutting.seen.filter((r) => r.method === "POST" && path.test(r.path));
  return { beyond, signal: controller.signal, cutting, repeats };
}

/** The same request, sent again with the same key and bytes. */
function repeatedOnce(sent: readonly { key: string; body: string }[]): void {
  assert.equal(sent.length, 2);
  assert.equal(sent[1]?.key, sent[0]?.key);
  assert.equal(sent[1]?.body, sent[0]?.body);
}

e2e("a create cancelled while it waits deletes its sandbox", async (t) => {
  const { beyond, signal } = abortOnAnswer(t, CREATE);
  await assert.rejects(
    beyond.sandboxes.create({ ...t.owned, signal }),
    itsReason,
  );
  await nothingLeft(t);
});

e2e("a create cancelled before its answer deletes its sandbox", async (t) => {
  const { beyond, signal, later } = abortInFlight(t, CREATE);
  later();
  await assert.rejects(
    beyond.sandboxes.create({ ...t.owned, signal }),
    itsReason,
  );
  assert.ok(t.requests.some((r) => r.startsWith("DELETE ")));
  await nothingLeft(t);
});

e2e("a cancelled create whose answer is lost asks again", async (t) => {
  const { beyond, signal, cutting, repeats } = await abortAndLose(t, CREATE);
  await using _ = cutting;
  await assert.rejects(
    beyond.sandboxes.create({ ...t.owned, signal }),
    itsReason,
  );
  repeatedOnce(repeats());
  await nothingLeft(t);
});

e2e("cancelling never deletes what an earlier call made", async (t) => {
  const idempotencyKey = t.name("again");
  const earlier = await t.sandbox({ idempotencyKey });
  // The API's clock is read to the second.
  await sleep(3000);
  const { beyond, signal } = abortOnAnswer(t, CREATE);
  await assert.rejects(
    beyond.sandboxes.create({ ...t.owned, idempotencyKey, signal }),
    itsReason,
  );
  assert.ok(!t.requests.some((r) => r.startsWith("DELETE ")));
  assert.equal((await earlier.refresh()).status, "active");
});

e2e("your own key is deleted though the second turned over", async (t) => {
  const controller = new AbortController();
  const beyond = t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      // The first wait: a later second's answer is heard, then the abort.
      if (
        init?.method === "GET" && /\/v1\/sandboxes\/[^/]+$/.test(url.pathname)
      ) {
        await intoSecond(50);
        await beyond.limits.get("max_snapshots");
        controller.abort(reason);
      }
      return await fetch(input, init);
    },
  });
  // Late in a second, so that the API's clock reads earlier than it is.
  await intoSecond(800);
  await assert.rejects(
    beyond.sandboxes.create({
      ...t.owned,
      idempotencyKey: t.name("turned"),
      signal: controller.signal,
    }),
    itsReason,
  );
  await nothingLeft(t);
});

e2e(
  "what an earlier call made in the same second is kept, and named",
  async (t) => {
    const idempotencyKey = t.name("twice");
    const warnings: Error[] = [];
    const listen = (warning: Error) => warnings.push(warning);
    process.on("warning", listen);
    t.defer(() => process.off("warning", listen));
    const controller = new AbortController();
    const earlier = await t.sandbox({ idempotencyKey });
    const second = Math.floor(earlier.state.createdAt.getTime() / 1000) * 1000;
    const beyond = t.client({
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        const url = new URL(input instanceof Request ? input.url : input);
        if (init?.method === "POST" && CREATE.test(url.pathname)) {
          controller.abort(reason);
        }
        // The SDK reads the API's clock from the answers. It is set to the
        // second of the first create, as when both calls are made within it.
        const headers = new Headers(response.headers);
        headers.set("date", new Date(second).toUTCString());
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      },
    });
    await assert.rejects(
      beyond.sandboxes.create({
        ...t.owned,
        idempotencyKey,
        signal: controller.signal,
      }),
      itsReason,
    );
    assert.equal((await earlier.refresh()).status, "active");
    assert.ok(!t.requests.some((r) => r.startsWith("DELETE ")));
    await eventually(() => {
      const warning = warnings.find((w) => w.message.includes(earlier.id));
      assert.ok(warning, "no warning names the sandbox");
      assert.equal(warning.name, "BeyondCleanupWarning");
      assert.deepEqual(field(warning, "sandboxIds"), [earlier.id]);
    });
  },
);

e2e(
  "a fork with your own key is deleted when cancelled",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const { beyond, signal } = abortOnAnswer(t, FORK);
    const here = await beyond.sandboxes.connect(source.id);
    await assert.rejects(
      here.fork({ idempotencyKey: t.name("fork"), ttlSeconds: 600, signal }),
      itsReason,
    );
    await nothingLeft(t, source.id);
  },
);

e2e("a create with your own key is deleted when cancelled", async (t) => {
  const { beyond, signal } = abortOnAnswer(t, CREATE);
  await assert.rejects(
    beyond.sandboxes.create({
      ...t.owned,
      idempotencyKey: t.name("mine"),
      signal,
    }),
    itsReason,
  );
  await nothingLeft(t);
});

e2e(
  "a fork cancelled before it starts sends no fork",
  { sandboxes: 1 },
  async (t) => {
    const source = await t.sandbox();
    await assert.rejects(
      source.fork({ ttlSeconds: 600, signal: AbortSignal.abort(reason) }),
      itsReason,
    );
    assert.ok(!t.requests.some((r) => r.endsWith("/fork")));
  },
);

e2e(
  "a fork cancelled while it waits deletes every child",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    const { beyond, signal, forked } = abortOnAnswer(t, FORK);
    const here = await beyond.sandboxes.connect(source.id);
    await assert.rejects(
      here.fork({ count: 2, ttlSeconds: 600, signal }),
      itsReason,
    );
    await nothingLeft(t, source.id);
    // The fork's own snapshot goes with its last child: the platform's doing.
    const [snapshotId] = forked;
    assert.ok(snapshotId);
    await eventually(async () => {
      await assert.rejects(
        t.beyond.snapshots.get(snapshotId),
        (e) => isBeyondError(e, "not_found"),
      );
    }, { within: 150_000, every: 2000 });
  },
);

e2e(
  "a fork cancelled before its answer deletes every child",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    const { beyond, signal, later } = abortInFlight(t, FORK);
    const here = await beyond.sandboxes.connect(source.id);
    later();
    await assert.rejects(
      here.fork({ count: 2, ttlSeconds: 600, signal }),
      itsReason,
    );
    assert.equal(t.requests.filter((r) => r.startsWith("DELETE ")).length, 2);
    await nothingLeft(t, source.id);
  },
);

e2e(
  "a cancelled fork whose answer is lost asks again",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    const { beyond, signal, cutting, repeats } = await abortAndLose(t, FORK);
    await using _ = cutting;
    const here = await beyond.sandboxes.connect(source.id);
    await assert.rejects(
      here.fork({ count: 2, ttlSeconds: 600, signal }),
      itsReason,
    );
    repeatedOnce(repeats());
    await nothingLeft(t, source.id);
  },
);

e2e(
  "a cancelled create that cannot delete warns, and still throws the reason",
  async (t) => {
    const controller = new AbortController();
    await using cutting = await proxy(({ method }) =>
      method === "DELETE" ? "cut" : "pass"
    );
    const beyond = t.client({
      baseUrl: cutting.url,
      maxRetries: 0,
      onResponse: ({ method }) => {
        if (method === "POST") controller.abort(reason);
      },
    });
    const warnings: Error[] = [];
    const listen = (warning: Error) => warnings.push(warning);
    process.on("warning", listen);
    t.defer(() => process.off("warning", listen));
    await assert.rejects(
      beyond.sandboxes.create({ ...t.owned, signal: controller.signal }),
      itsReason,
    );
    const mine = await t.beyond.sandboxes.list({ labels: t.owned.labels })
      .page();
    const [left] = mine.items;
    assert.ok(left);
    await eventually(() => {
      const warning = warnings.find((w) => w.message.includes(left.id));
      assert.ok(warning, "no warning names the sandbox");
      assert.equal(warning.name, "BeyondCleanupWarning");
      assert.deepEqual(field(warning, "sandboxIds"), [left.id]);
    });
    assert.deepEqual(Object.keys(reason), []);
  },
);

e2e(
  "a cancelled create whose answer never comes warns how to find it",
  async (t) => {
    const controller = new AbortController();
    let silent = true;
    let asked = 0;
    const beyond = t.client({
      maxRetries: 0,
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        const url = new URL(input instanceof Request ? input.url : input);
        if (!silent || init?.method !== "POST" || !CREATE.test(url.pathname)) {
          return response;
        }
        asked++;
        controller.abort(reason);
        await sleep(60_000, undefined, { signal: init.signal ?? undefined });
        return response;
      },
    });
    const warnings: Error[] = [];
    const listen = (warning: Error) => warnings.push(warning);
    process.on("warning", listen);
    t.defer(() => process.off("warning", listen));
    const options = {
      ...t.owned,
      idempotencyKey: t.name("silent"),
      name: t.name("silent"),
    };
    const began = Date.now();
    await assert.rejects(
      beyond.sandboxes.create({ ...options, signal: controller.signal }),
      itsReason,
    );
    const took = Date.now() - began;
    assert.ok(took >= 10_000 && took < 15_000, `${took}`);
    assert.equal(asked, 1);
    const warning = await eventually(() => {
      const found = warnings.find((w) =>
        field(w, "idempotencyKey") === options.idempotencyKey
      );
      assert.ok(found, "no warning");
      return found;
    });
    assert.equal(warning.name, "BeyondCleanupWarning");
    assert.equal(field(warning, "sandboxName"), options.name);
    // What the warning says to do finds it.
    silent = false;
    const found = await beyond.sandboxes.create(options);
    assert.equal(found.name, options.name);
    await found.delete();
    await nothingLeft(t);
  },
);
