import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import {
  changed,
  e2e,
  eventually,
  holdReply,
  inside,
  isMint,
  output,
  recording,
  type Sent,
  toSandbox,
} from "./kit/index.ts";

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

const sshKeygen = (flag: "-l" | "-L", input: string) =>
  execFileSync("ssh-keygen", [flag, "-f", "-"], {
    input: `${input}\n`,
    encoding: "utf8",
  });

const fingerprint = (text: string) => /SHA256:\S+/.exec(text)?.[0];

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
  // Its lifetime is the one asked for: then it lets nobody in.
  const short = await sandbox.previewUrl({ ttlSeconds: 10 });
  assert.ok(admitted(await statusOf(short.url)));
  await eventually(
    async () => assert.ok(!admitted(await statusOf(short.url))),
    { within: 60_000, every: 2000 },
  );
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

e2e("one caller's abort does not fail another's token", async (t) => {
  const { id } = await t.sandbox();
  const controller = new AbortController();
  const reason = new Error("not needed");
  const beyond = t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === `/v1/sandboxes/${id}`) controller.abort(reason);
      return await fetch(input, init);
    },
  });
  // A listed sandbox has no address yet: both calls wait for one read of it.
  for await (
    const listed of beyond.sandboxes.list({ labels: t.owned.labels })
  ) {
    if (listed.id !== id) continue;
    const first = listed.execToken({ signal: controller.signal });
    const second = listed.execToken();
    await assert.rejects(first, (e) => e === reason);
    assert.ok((await second).token.reveal());
  }
  assert.ok(controller.signal.aborted);
});

e2e("an SSH certificate is signed for the key given", async (t) => {
  const sandbox = await t.sandbox();
  const publicKey = sshPublicKey();
  const certificate = await sandbox.sshCertificate({
    publicKey,
    ttlSeconds: 120,
  });
  // As OpenSSH reads it: your key, that principal, for that long.
  const read = sshKeygen("-L", certificate.certificate);
  assert.ok(fingerprint(read));
  assert.equal(fingerprint(read), fingerprint(sshKeygen("-l", publicKey)));
  assert.ok(read.includes(certificate.principal), read);
  const [, from = "", to = ""] = /Valid: from (\S+) to (\S+)/.exec(read) ?? [];
  const life = Date.parse(to) - Date.parse(from);
  assert.ok(life >= 120_000 && life <= 300_000, `${from} to ${to}`);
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

e2e("a token the sandbox refuses is replaced, once", async (t) => {
  let mints = 0;
  let spoil = 1;
  // A 503 is a sandbox not reachable yet, which is waited out.
  const reached: Sent[] = [];
  const traffic = recording(async (sent, response) => {
    if (response.status !== 503) reached.push(sent);
    if (!isMint(sent) || ++mints > spoil) return response;
    return await changed(response, () => ({ token: "not.a.token" }));
  });
  const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
    t.owned,
  );
  assert.equal((await sandbox.exec("echo", ["ok"])).stdout, "ok\n");
  assert.equal(mints, 2);
  const toIt = () => reached.filter((s) => toSandbox(s, sandbox.id)).length;
  assert.equal(toIt(), 2);
  // Refused again with a new one: the refusal is yours, after two tries.
  spoil = Number.POSITIVE_INFINITY;
  await sandbox.revokeExecTokens();
  const before = toIt();
  await assert.rejects(
    sandbox.exec("true"),
    (e) =>
      isBeyondError(e, "unauthorized") || isBeyondError(e, "unauthenticated"),
  );
  assert.equal(toIt(), before + 2);
});

e2e("a traffic token that changed is read again", async (t) => {
  let stale = true;
  const statuses: number[] = [];
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      if (url.pathname === "/v1/exec") {
        statuses.push(response.status);
        if (response.status === 403) stale = false;
        return response;
      }
      return stale && /^\/v1\/sandboxes(\/[^/]+)?$/.test(url.pathname)
          && response.ok
        ? await changed(response, () => ({ traffic_access_token: "stale" }))
        : response;
    },
  }).sandboxes.create(t.owned);
  assert.equal((await sandbox.exec("echo", ["ok"])).stdout, "ok\n");
  assert.deepEqual(statuses.filter((s) => s !== 503), [403, 200]);
});

e2e("a token request that never answers holds nothing up", async (t) => {
  let mints = 0;
  const held = holdReply(/\/exec-token$/, 60_000);
  const began = Date.now();
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      return url.pathname.endsWith("/exec-token") && ++mints === 1
        ? await held(input, init)
        : await fetch(input, init);
    },
  }).sandboxes.create(t.owned);
  assert.equal((await sandbox.exec("echo", ["ok"])).stdout, "ok\n");
  assert.ok(Date.now() - began < 30_000);
  assert.equal(mints, 2);
});

e2e("onRequest and onResponse see a sandbox's own requests", async (t) => {
  const asked: string[] = [];
  const answered: number[] = [];
  const sandbox = await t.client({
    onRequest: ({ url }) => asked.push(url),
    onResponse: ({ url, status }) => {
      if (url.endsWith("/v1/exec")) answered.push(status);
    },
  }).sandboxes.create(t.owned);
  await sandbox.exec("true");
  const { execUrl } = await sandbox.execToken();
  assert.ok(asked.includes(new URL("v1/exec", execUrl).href));
  // A 503 is a sandbox not reachable yet, which is waited out.
  assert.deepEqual(answered.filter((s) => s !== 503), [200]);
});

e2e("a command aborted while it waits for a token never runs", async (t) => {
  const stop = new AbortController();
  const reason = new Error("enough");
  let armed = false;
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (armed && url.pathname.endsWith("/exec-token")) stop.abort(reason);
      return await fetch(input, init);
    },
  }).sandboxes.create(t.owned);
  await sandbox.revokeExecTokens();
  armed = true;
  await assert.rejects(
    sandbox.shell("touch /root/ran", { signal: stop.signal }),
    (e) => e === reason,
  );
  armed = false;
  // Longer than a token takes, so that a command sent late has run.
  await sandbox.shell("sleep 5");
  assert.equal(await output(sandbox, "ls /root/ran || echo no"), "no");
});
