import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { e2e, eventually, inside } from "./kit/index.ts";

/** A length-prefixed field of the SSH wire format. */
function field(bytes: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

/** An ed25519 public key as OpenSSH writes it. */
function sshPublicKey(): string {
  const { publicKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const blob = Buffer.concat([field(Buffer.from("ssh-ed25519")), field(raw)]);
  return `ssh-ed25519 ${blob.toString("base64")}`;
}

async function statusOf(
  url: string,
  headers: Record<string, string> = {},
): Promise<number> {
  return (await fetch(url, { headers, redirect: "manual" })).status;
}

const admitted = (status: number) => status !== 401 && status !== 403;

e2e("a private port needs the traffic token or a preview link", async (t) => {
  const sandbox = await t.sandbox();
  // Waits until the sandbox can be reached.
  await inside(sandbox, "true");
  const url = sandbox.url();
  const traffic = sandbox.trafficAccessToken;
  assert.ok(url && traffic);
  // Nothing listens on the port, so what differs is who is let in.
  assert.ok(!admitted(await statusOf(url)));
  assert.ok(
    admitted(
      await statusOf(url, {
        "beyond-traffic-access-token": traffic.reveal(),
      }),
    ),
  );
  const link = await sandbox.previewUrl({ ttlSeconds: 120 });
  assert.ok(link.expiresAt);
  assert.ok(link.expiresAt.getTime() <= Date.now() + 121_000);
  assert.ok(admitted(await statusOf(link.url)));
});

e2e("public traffic opens a port, and private closes it again", async (t) => {
  const sandbox = await t.sandbox();
  // Waits until the sandbox can be reached.
  await inside(sandbox, "true");
  const url = sandbox.url();
  assert.ok(url);
  assert.ok(!admitted(await statusOf(url)));

  const open = await sandbox.update({ publicTraffic: true });
  assert.equal(open.publicTraffic, true);
  assert.equal(sandbox.trafficAccessToken?.reveal(), undefined);
  assert.ok(admitted(await statusOf(url)));
  assert.deepEqual(await sandbox.previewUrl(), { url, expiresAt: null });
  await assert.rejects(sandbox.previewUrl({ port: 9999 }), {
    name: "BeyondError",
  });

  const closed = await sandbox.update({ publicTraffic: false });
  assert.equal(closed.publicTraffic, false);
  assert.ok(!admitted(await statusOf(url)));
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
  assert.ok(
    admitted(
      await statusOf(url, {
        "beyond-traffic-access-token": traffic.reveal(),
      }),
    ),
  );
});

e2e("revoking cancels every command token", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "true");
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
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
});

e2e("an SSH certificate is signed for the key given", async (t) => {
  const sandbox = await t.sandbox();
  const certificate = await sandbox.sshCertificate({
    publicKey: sshPublicKey(),
    ttlSeconds: 120,
  });
  assert.match(certificate.certificate, /^ssh-ed25519-cert/);
  assert.ok(certificate.principal);
  assert.ok(certificate.validUntil.getTime() <= Date.now() + 130_000);
});

e2e("a preview link opens the port it was made for", async (t) => {
  const sandbox = await t.sandbox({ httpPorts: [3000, 3001] });
  await sandbox.jobs.start("sh", [
    "-c",
    "cd /tmp && echo second > at && exec python3 -m http.server 3001",
  ]);
  const link = await sandbox.previewUrl({ port: 3001 });
  assert.equal(
    new URL(link.url).hostname,
    new URL(sandbox.url(3001) ?? "").hostname,
  );
  await eventually(async () => {
    // Opening it sets a cookie and sends the browser to the clean address.
    const opened = await fetch(link.url, { redirect: "manual" });
    const [cookie = ""] = opened.headers.getSetCookie();
    const answer = await fetch(new URL("/at", link.url), {
      headers: { cookie: cookie.split(";")[0] ?? "" },
    });
    assert.equal(await answer.text(), "second\n");
  });
});

e2e("a command token stops working when you said", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "true");
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
  const asked = new Date(Date.now() + 20_000);
  const token = await sandbox.execToken({ expiresAt: asked });
  assert.ok(Math.abs(token.expiresAt.getTime() - asked.getTime()) < 2000);
  const run = async () =>
    (await fetch(new URL("v1/exec", token.execUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token.token.reveal()}`,
        "beyond-traffic-access-token": traffic.reveal(),
        "content-type": "application/json",
      },
      body: JSON.stringify({ command: "true" }),
    })).status;
  assert.equal(await run(), 200);
  await eventually(async () => assert.equal(await run(), 401), {
    within: 90_000,
    every: 2000,
  });
});

e2e(
  "a clock that jumps back costs no command",
  // `Date.now` is this process's.
  { exclusive: true },
  async (t) => {
    const sandbox = await t.sandbox();
    await inside(sandbox, "true");
    await sandbox.revokeExecTokens();
    const real = Date.now;
    t.defer(() => {
      Date.now = real;
    });
    // After the last answer the SDK heard: its idea of the server's time is now
    // three hours behind.
    Date.now = () => real() - 3 * 3_600_000;
    assert.equal((await sandbox.exec("echo", ["ok"])).stdout, "ok\n");
  },
);
