import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, test } from "node:test";
import { client, inside, owned, removeLeftovers } from "./support.ts";

const beyond = client();
after(() => removeLeftovers(beyond));

/** A length-prefixed field of the SSH wire format. */
function field(bytes: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

async function statusOf(
  url: string,
  headers: Record<string, string> = {},
): Promise<number> {
  return (await fetch(url, { headers, redirect: "manual" })).status;
}

/** An ed25519 public key as OpenSSH writes it. */
function sshPublicKey(): string {
  const { publicKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const blob = Buffer.concat([field(Buffer.from("ssh-ed25519")), field(raw)]);
  return `ssh-ed25519 ${blob.toString("base64")}`;
}

void test("preview links, traffic token, token revoke and SSH certificate", async () => {
  await using sandbox = await beyond.sandboxes.create(owned);
  // Waits until the sandbox can be reached.
  await inside(sandbox, "true");
  const url = sandbox.url();
  const traffic = sandbox.trafficAccessToken;
  assert.ok(url && traffic);
  // Nothing listens on the port, so what differs is who is let in.
  const refused = await statusOf(url);
  assert.ok(refused === 401 || refused === 403, String(refused));
  const admitted = await statusOf(url, {
    "beyond-traffic-access-token": traffic.reveal(),
  });
  assert.ok(admitted !== 401 && admitted !== 403, String(admitted));

  const link = await sandbox.previewUrl({ ttlSeconds: 120 });
  assert.ok(link.expiresAt);
  assert.ok(link.expiresAt.getTime() <= Date.now() + 121_000);
  const opened = await statusOf(link.url);
  assert.ok(opened !== 401 && opened !== 403, String(opened));

  const old = await sandbox.execToken();
  const run = async () =>
    (await fetch(new URL("v1/exec", old.execUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${old.token.reveal()}`,
        "beyond-traffic-access-token": traffic.reveal(),
        "content-type": "application/json",
      },
      body: JSON.stringify({ command: "true" }),
    })).status;
  assert.equal(await run(), 200);
  await sandbox.revokeExecTokens();
  assert.equal(await run(), 401);

  const certificate = await sandbox.sshCertificate({
    publicKey: sshPublicKey(),
    ttlSeconds: 120,
  });
  assert.match(certificate.certificate, /^ssh-ed25519-cert/);
  assert.ok(certificate.principal);
  assert.ok(certificate.validUntil.getTime() <= Date.now() + 130_000);

  const open = await sandbox.update({ publicTraffic: true });
  assert.equal(open.publicTraffic, true);
  assert.equal(sandbox.trafficAccessToken, null);
  assert.deepEqual(await sandbox.previewUrl(), {
    url: sandbox.url(),
    expiresAt: null,
  });
  await assert.rejects(
    sandbox.previewUrl({ port: 9999 }),
    (e) => isBeyondError(e),
  );
});

void test("metrics and status events of one sandbox", async () => {
  await using sandbox = await beyond.sandboxes.create(owned);
  await sandbox.pause();
  await sandbox.resume();
  const range = {
    start: new Date(Date.now() - 600_000),
    end: new Date(Date.now() + 60_000),
  };
  const metrics = await sandbox.metrics({
    ...range,
    names: ["running_seconds"],
  });
  assert.equal(metrics.metrics[0]?.name, "running_seconds");
  assert.equal(metrics.metrics[0]?.values.length, metrics.timestamps.length);

  const types = new Set<string>();
  for await (const event of sandbox.events({ ...range, limit: 1 })) {
    assert.ok(event.at >= range.start);
    types.add(event.type);
  }
  assert.ok(types.size > 0, "no events");
});

void test("activity says null where there is nothing to say", async () => {
  await using plain = await beyond.sandboxes.create(owned);
  assert.equal(plain.state.idleTtlSeconds, null);
  const off = await plain.activity();
  assert.equal(off.eligibleAt, null);
  for (const at of [off.lastActiveAt, off.observedAt]) {
    assert.ok(at === null || at.getTime() > 0);
  }
  assert.ok(["active", "idle", "unknown"].includes(off.state));

  await using timed = await beyond.sandboxes.create({
    ...owned,
    idleTtlSeconds: 3600,
  });
  assert.equal(timed.state.idleTtlSeconds, 3600);
  const on = await timed.activity();
  assert.ok(on.eligibleAt && on.eligibleAt > timed.state.createdAt);
});

void test("limits can be read", async () => {
  const all = await beyond.limits.list();
  assert.ok(all.some((l) => l.name === "max_live_sandboxes"));
  const one = await beyond.limits.get("max_live_sandboxes");
  assert.equal(one.name, "max_live_sandboxes");
  assert.equal(typeof one.value, "number");
  assert.equal(typeof one.used, "number");
});
