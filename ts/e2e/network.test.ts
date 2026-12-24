// Lost replies and redirects, made by a small proxy between the SDK and the
// real API. It only cuts or redirects; it never answers for the API.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { after, test } from "node:test";
import { client, owned, removeLeftovers, run, setting } from "./support.ts";

const direct = client();
const servers: Server[] = [];
after(async () => {
  for (const server of servers) server.close();
  await removeLeftovers(direct);
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  return `http://127.0.0.1:${address.port}`;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  request.setEncoding("base64");
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.from(String(chunk), "base64"));
  }
  return Buffer.concat(chunks);
}

interface Sent {
  readonly path: string;
  readonly key: string;
  readonly body: string;
}

/**
 * Passes everything to the real API. The first POST to a path matching `cut`
 * is carried out, then its reply is thrown away with the connection.
 */
async function cuttingProxy(cut: RegExp) {
  const sent: Sent[] = [];
  let done = false;
  const url = await listen(createServer((request, response) => {
    void (async () => {
      const body = await bodyOf(request);
      const path = request.url ?? "/";
      const headers = new Headers();
      for (const name of ["x-api-key", "content-type", "idempotency-key"]) {
        const value = request.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      const lose = request.method === "POST" && cut.test(path);
      if (lose) {
        sent.push({
          path,
          key: headers.get("idempotency-key") ?? "",
          body: body.toString("base64"),
        });
      }
      const upstream = await fetch(setting("BEYOND_BASE_URL") + path, {
        method: request.method ?? "GET",
        headers,
        body: body.length === 0 ? null : body,
      });
      const reply = Buffer.from(await upstream.arrayBuffer());
      if (lose && !done) {
        done = true;
        assert.ok(upstream.ok, `the real call failed: ${upstream.status}`);
        request.socket.destroy();
        return;
      }
      response.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") ?? "",
      });
      response.end(reply);
    })().catch(() => request.socket.destroy());
  }));
  return { beyond: client({ baseUrl: url }), sent };
}

function sameBytesTwice(sent: readonly Sent[]): void {
  assert.equal(sent.length, 2);
  assert.ok(sent[0]?.key);
  assert.deepEqual(sent[1], sent[0]);
}

void test("a lost reply to create, fork and snapshot gives back the same one", async () => {
  const creating = await cuttingProxy(/^\/v1\/sandboxes$/);
  const source = await creating.beyond.sandboxes.create(owned);
  sameBytesTwice(creating.sent);
  const named: string[] = [];
  for await (const s of direct.sandboxes.list({ labels: { run } })) {
    named.push(s.id);
  }
  assert.deepEqual(named, [source.id]);

  const forking = await cuttingProxy(/\/fork$/);
  const here = await forking.beyond.sandboxes.connect(source.id);
  {
    await using forks = await here.fork({ ttlSeconds: 600 });
    sameBytesTwice(forking.sent);
    const all: string[] = [];
    for await (const s of direct.sandboxes.list({ labels: { run } })) {
      all.push(s.id);
    }
    assert.deepEqual(all.toSorted(), [source.id, forks[0].id].toSorted());
  }

  const saving = await cuttingProxy(/^\/v1\/snapshots$/);
  const again = await saving.beyond.sandboxes.connect(source.id);
  const saved = await again.snapshot({ mode: "filesystem" });
  try {
    sameBytesTwice(saving.sent);
    const listed: string[] = [];
    for await (const s of direct.snapshots.list({ sandboxId: source.id })) {
      listed.push(s.id);
    }
    assert.deepEqual(listed, [saved.id]);
  } finally {
    await saved.delete();
  }
  await source.delete();
});

void test("a redirect is refused and nothing follows it", async () => {
  const reached: string[] = [];
  const elsewhere = await listen(createServer((request, response) => {
    reached.push(request.url ?? "");
    response.end();
  }));
  for (const status of [301, 302, 303, 307, 308]) {
    let asked = 0;
    const redirecting = await listen(createServer((request, response) => {
      asked++;
      response.writeHead(status, { location: elsewhere + request.url });
      response.end();
    }));
    await assert.rejects(
      client({ baseUrl: redirecting }).sandboxes.create(owned),
      (e) => isBeyondError(e, "protocol") && e.status === status,
    );
    assert.equal(asked, 1);
  }
  assert.deepEqual(reached, []);
});
