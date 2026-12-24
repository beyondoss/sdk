// Variables and secrets on real sandboxes. A real server opening what the SDK
// sealed is the proof that the format is right. Hosts only ever see made-up
// values.
import {
  type EnvEvent,
  isBeyondError,
  type OwnedSandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  eventually,
  made,
  output,
  ready,
  received,
  recorder,
} from "./env-support.ts";
import { client, owned, removeLeftovers, run } from "./support.ts";

const beyond = client();
const group = `${run}-env`;

// One number for the query check: httpbin's bytes depend on its seed.
const number = String(1_000_000_000 + Math.floor(Math.random() * 1e8));
const token = made();
const inUrl = made();
const shared = made();

let sandbox: OwnedSandbox;
let appId: string;

/**
 * Deletes something sandboxes were using. Their own deletion finishes a moment
 * after it is accepted.
 */
async function whenFree(remove: () => Promise<void>): Promise<void> {
  for (let attempt = 0;; attempt++) {
    try {
      await remove();
      return;
    } catch (error) {
      if (isBeyondError(error, "not_found")) return;
      const inUse = isBeyondError(error, "conflict")
        || isBeyondError(error, "snapshot_in_use");
      if (!inUse || attempt === 60) throw error;
      await sleep(1000);
    }
  }
}

before(async () => {
  const probe = await beyond.sandboxes.create({ ...owned });
  appId = probe.state.appId;
  await probe.delete();
  await beyond.envGroups.replace(appId, group, {
    SHARED: { value: shared, allowedHosts: ["httpbin.org"] },
    REGION: { value: "west", secret: false },
  });
  // secret-use, env-one, env-refs: one map, and nothing else is needed.
  sandbox = await beyond.sandboxes.create({
    ...owned,
    appId,
    envVars: {
      TOKEN: { value: token, allowedHosts: ["httpbin.org"] },
      IN_URL: { value: inUrl, allowedHosts: ["httpbin.org"], inUrl: true },
      SEED: { value: number, allowedHosts: ["httpbin.org"], inUrl: true },
      PORT: { value: "8080", secret: false },
      TEAM: { from: `groups.${group}.SHARED` },
      SELF: { value: "port-${{ self.PORT }}", secret: false },
      FROM_GROUP: {
        value: `\${{ groups.${group}.REGION }}`,
        secret: false,
      },
      ESCAPED: { value: "$${{ self.PORT }}", secret: false },
    },
  });
});

after(async () => {
  await removeLeftovers(beyond);
  await whenFree(() => beyond.envGroups.delete(appId, group));
});

void test("a secret is a placeholder inside, and the real value at its host", async () => {
  const placeholder = await output(sandbox, "printf %s \"$TOKEN\"");
  assert.equal(placeholder.length, token.length);
  assert.notEqual(placeholder, token);
  assert.equal(
    await output(sandbox, `env | grep -c -F '${token}' || true`),
    "0",
  );
  assert.equal(await received(sandbox, "TOKEN", token), "200");
  assert.equal(await received(sandbox, "TEAM", shared), "200");
  assert.equal(await output(sandbox, "printf %s \"$PORT\""), "8080");

  // Another host is sent the placeholder, which it does not accept.
  const other = await output(
    sandbox,
    `curl -s -m 20 -o /dev/null -w '%{http_code}' -u "postman:$TOKEN" https://postman-echo.com/basic-auth`,
  );
  assert.notEqual(other, "200");
  const { vars } = await sandbox.env.list();
  assert.equal(vars["TOKEN"]?.secret, true);
  assert.equal(vars["PORT"]?.secret, false);
  assert.equal(vars["TOKEN"]?.generation, 1n);
});

void test("settings can point at other values, and $${{ stays text", async () => {
  assert.equal(
    await output(
      sandbox,
      `printf '%s|%s|%s' "$SELF" "$FROM_GROUP" "$ESCAPED"`,
    ),
    "port-8080|west|${{ self.PORT }}",
  );
});

void test("inUrl reaches the path and the query, and never a body", async () => {
  const path = (name: string, value: string) =>
    output(
      sandbox,
      `curl -s -m 20 -o /dev/null -w '%{http_code}' -u u:${value} "https://httpbin.org/basic-auth/u/$${name}"`,
    );
  assert.equal(await path("IN_URL", inUrl), "200");
  assert.equal(await path("TOKEN", token), "401");

  const bytes = await fetch(`https://httpbin.org/bytes/16?seed=${number}`);
  const digest = createHash("sha256")
    .update(new Uint8Array(await bytes.arrayBuffer())).digest("hex");
  assert.equal(
    await output(
      sandbox,
      `curl -s -m 20 "https://httpbin.org/bytes/16?seed=$SEED" | sha256sum | cut -d' ' -f1`,
    ),
    digest,
  );

  // Responses are masked, so the body is sent as bytes: httpbin answers with
  // them in base64, which shows what really arrived.
  const echoed = await output(
    sandbox,
    `{ printf x; head -c1 /dev/zero; printf %s "$IN_URL"; } > /tmp/body
     printf '%s\\n' "$IN_URL"
     curl -s -m 20 --data-binary @/tmp/body -H 'content-type: application/octet-stream' https://httpbin.org/anything | grep '"data"' | sed 's/.*base64,//; s/".*//'`,
  );
  const [placeholder = "", data = ""] = echoed.split("\n");
  assert.equal(
    Buffer.from(data, "base64").toString("utf8"),
    `x\0${placeholder}`,
  );
  assert.notEqual(placeholder, inUrl);
});

void test("a secret does not travel over plain HTTP", async () => {
  const status = await output(
    sandbox,
    `curl -s -m 20 -o /dev/null -w '%{http_code}' -u "u:$TOKEN" http://httpbin.org/basic-auth/u/${token} || true`,
  );
  assert.notEqual(status, "200");
});

void test("every form of allowed host works", async () => {
  const change = await sandbox.env.setAll({
    PORTED: { value: token, allowedHosts: ["httpbin.org:443"] },
    WILD: { value: made(), allowedHosts: ["*.google.com"] },
    WILD_PORT: { value: made(), allowedHosts: ["*.github.com:443"] },
  });
  // Names the program does not have yet.
  assert.deepEqual(change.appliesNow, []);
  assert.deepEqual(change.appliesAtRestart, ["PORTED", "WILD", "WILD_PORT"]);
  await sandbox.restart();
  await ready(sandbox);
  assert.equal(await received(sandbox, "PORTED", token), "200");

  // No echo service has subdomains: the node's record of each use is the proof.
  await output(
    sandbox,
    `curl -s -m 20 -o /dev/null -H "x-k: $WILD" https://www.google.com/
     curl -s -m 20 -o /dev/null -H "x-k: $WILD_PORT" https://api.github.com/`,
  );
  const used = async () => {
    const hosts: string[] = [];
    for await (
      const event of beyond.envEvents.list(
        { serviceId: sandbox.id },
        { action: "used" },
      )
    ) {
      if (event.key.startsWith("WILD")) {
        hosts.push(`${event.key} ${event.host}`);
      }
    }
    return hosts.toSorted().join(", ");
  };
  const wanted = "WILD www.google.com, WILD_PORT api.github.com";
  assert.equal(await eventually(used, wanted), wanted);
});

void test("a rotated secret needs no restart, running or paused", async () => {
  const placeholder = await output(sandbox, "printf %s \"$TOKEN\"");
  const second = made();
  const running = await sandbox.env.set("TOKEN", {
    value: second,
    allowedHosts: ["httpbin.org"],
  });
  assert.deepEqual(running.appliesNow, ["TOKEN"]);
  assert.deepEqual(running.appliesAtRestart, []);
  assert.equal(
    await eventually(() => received(sandbox, "TOKEN", second), "200"),
    "200",
  );
  assert.equal(await output(sandbox, "printf %s \"$TOKEN\""), placeholder);
  assert.equal(await received(sandbox, "TOKEN", token), "401");

  const third = made();
  await sandbox.pause();
  await sandbox.env.set("TOKEN", {
    value: third,
    allowedHosts: ["httpbin.org"],
  });
  await sandbox.resume();
  await ready(sandbox);
  assert.equal(
    await eventually(() => received(sandbox, "TOKEN", third), "200"),
    "200",
  );
  assert.equal((await sandbox.env.list()).vars["TOKEN"]?.generation, 3n);
});

void test("a changed setting says it needs a restart", async () => {
  const change = await sandbox.env.set("PORT", {
    value: "9090",
    secret: false,
  });
  assert.deepEqual(change.appliesNow, []);
  assert.deepEqual(change.appliesAtRestart, ["PORT"]);
  assert.equal(await output(sandbox, "printf %s \"$PORT\""), "8080");
  await sandbox.restart();
  await ready(sandbox);
  assert.equal(await output(sandbox, "printf %s \"$PORT\""), "9090");
});

void test("two writers at once: one wins, one gets a typed conflict", async () => {
  // Both read the same stored version before either write is let through.
  let waiting = 0;
  const gate = new EventEmitter();
  const both = once(gate, "both");
  const held: typeof fetch = async (input, init) => {
    if (init?.method === "PUT") {
      if (++waiting === 2) gate.emit("both");
      await both;
    }
    return await fetch(input, init);
  };
  const writer = async () => {
    const other = await client({ fetch: held }).sandboxes.connect(sandbox.id);
    return await other.env.set("PORT", { value: "1", secret: false });
  };
  const results = await Promise.allSettled([writer(), writer()]);
  const lost = results.filter((r) => r.status === "rejected");
  assert.equal(lost.length, 1);
  const error: unknown = lost[0]?.reason;
  assert.ok(isBeyondError(error, "generation_conflict"), String(error));
  assert.equal(error.key, "PORT");
  assert.equal(typeof error.nextGeneration, "bigint");
});

void test("a deleted name can be set again", async () => {
  await sandbox.env.delete("PORTED");
  await sandbox.env.delete("NEVER_SET");
  const change = await sandbox.env.set("PORTED", {
    value: made(),
    allowedHosts: ["httpbin.org"],
  });
  assert.deepEqual(change.appliesAtRestart, ["PORTED"]);
  const stored = (await sandbox.env.list()).vars["PORTED"];
  assert.equal(stored?.revoked, false);
});

void test("a secret cannot quietly become a setting, and widening is told", async () => {
  await assert.rejects(
    sandbox.env.set("TOKEN", { value: "plain", secret: false }),
    (e) => isBeyondError(e, "would_expose"),
  );
  const widened = await sandbox.env.set("TOKEN", {
    value: made(),
    allowedHosts: ["httpbin.org", "postman-echo.com"],
  });
  const [warning] = widened.warnings;
  assert.equal(warning?.code, "allowed_hosts_widened");
  assert.match(warning.message, /postman-echo\.com/);
  const url = await sandbox.env.set("TOKEN", {
    value: made(),
    allowedHosts: ["httpbin.org", "postman-echo.com"],
    inUrl: true,
  });
  assert.equal(url.warnings[0]?.code, "in_url_enabled");

  await sandbox.env.delete("TOKEN");
  const exposed = await sandbox.env.set("TOKEN", {
    value: "plain",
    secret: false,
  });
  assert.deepEqual(exposed.appliesAtRestart, ["TOKEN"]);
});

void test("each refusal has a type", async () => {
  await assert.rejects(
    sandbox.env.set("_PLAT_X", { value: "1", secret: false }),
    (e) => isBeyondError(e, "env_name_reserved"),
  );
  await assert.rejects(
    beyond.sandboxes.create({
      ...owned,
      envVars: { _PLAT_X: { value: "1", secret: false } },
    }),
    (e) => isBeyondError(e, "env_name_reserved"),
  );
  const large = { value: "large ".repeat(10_000), secret: false } as const;
  await assert.rejects(
    sandbox.env.setAll({ A: large, B: large, C: large }),
    (e) => isBeyondError(e, "env_too_large"),
  );
  await assert.rejects(
    sandbox.env.set("BAD", { value: "${{ nope.X }}", secret: false }),
    (e) => isBeyondError(e, "refs_invalid"),
  );
});

void test("a shared group in use cannot be deleted", async () => {
  await assert.rejects(beyond.envGroups.delete(appId, group), (error) => {
    assert.ok(isBeyondError(error, "conflict"), String(error));
    assert.ok(error.message.includes(sandbox.name), error.message);
    return true;
  });
});

void test("a group's variables can be read, changed and removed, never its values", async () => {
  const name = `${run}-edit`;
  const key = made();
  try {
    await beyond.envGroups.replace(appId, name, {
      A: { value: key, allowedHosts: ["httpbin.org"] },
    });
    await beyond.envGroups.update(appId, name, {
      B: { value: "b", secret: false },
    });
    await beyond.envGroups.set(appId, name, "A", {
      value: made(),
      allowedHosts: ["httpbin.org"],
    });
    const changed = await beyond.envGroups.get(appId, name);
    assert.equal(changed.vars["A"]?.generation, 2n);
    assert.equal(changed.vars["B"]?.secret, false);
    assert.ok(
      (await beyond.envGroups.list(appId)).some((g) => g.name === name),
    );
    assert.ok(!JSON.stringify(changed, (_, v) => String(v)).includes(key));
    await beyond.envGroups.unset(appId, name, "B");
    const left = await beyond.envGroups.get(appId, name);
    assert.deepEqual(Object.keys(left.vars), ["A"]);
    await assert.rejects(
      beyond.envGroups.set(appId, name, "C", {
        value: "${{ self.A }}",
        secret: false,
      }),
      (e) =>
        isBeyondError(e, "invalid_env_var")
        && e.reason === "secret_in_setting",
    );

    const events: EnvEvent[] = [];
    for await (
      const event of beyond.envEvents.list({ groupId: left.id })
    ) events.push(event);
    assert.ok(events.some((e) => e.action === "set" && e.key === "A"));
    assert.ok(events.some((e) => e.action === "delete" && e.key === "B"));
  } finally {
    await beyond.envGroups.delete(appId, name);
  }
});

void test("a fork keeps the variables and can replace each one", async () => {
  const kept = made();
  const replaced = made();
  await sandbox.env.setAll({
    KEPT: { value: kept, allowedHosts: ["httpbin.org"] },
    SWAPPED: { value: made(), allowedHosts: ["httpbin.org"] },
  });
  await sandbox.restart();
  await ready(sandbox);
  await using forks = await sandbox.fork({
    ttlSeconds: 600,
    labels: { run },
    envVars: {
      SWAPPED: { value: replaced, allowedHosts: ["httpbin.org"] },
      ADDED: { value: "child", secret: false },
    },
  });
  const [child] = forks;
  await ready(child);
  assert.equal(await received(child, "KEPT", kept), "200");
  assert.equal(await received(child, "SWAPPED", replaced), "200");
  assert.equal(await output(child, "printf %s \"$ADDED\""), "child");
  const { vars } = await child.env.list();
  assert.equal(vars["SWAPPED"]?.generation, 2n);
  assert.equal(vars["KEPT"]?.generation, 1n);
});

void test("a start from a snapshot or a template has no variables", async () => {
  const template = `${run}-tpl`;
  const snapshot = await sandbox.snapshot({ template });
  try {
    for (const source of [{ snapshotId: snapshot.id }, { template }]) {
      await using copy = await beyond.sandboxes.create({ ...owned, ...source });
      assert.deepEqual((await copy.env.list()).vars, {});
    }
  } finally {
    await whenFree(() => snapshot.delete());
  }
});

void test("sealed values never cross the wire in the clear", async () => {
  const { fetch: recording, sent } = recorder();
  const secret = made();
  const setting = made();
  const watched = await client({ fetch: recording }).sandboxes.connect(
    sandbox.id,
  );
  await watched.env.setAll({
    SEALED: { value: secret, allowedHosts: ["httpbin.org"] },
    ALSO: { value: setting, secret: false },
  });
  const bodies = sent.map((request) => request.body).join("\n");
  assert.ok(bodies.includes("\"sealed\""));
  for (const value of [secret, setting]) {
    assert.ok(!bodies.includes(value));
    assert.ok(!bodies.includes(Buffer.from(value).toString("base64")));
  }
});
