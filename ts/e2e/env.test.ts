// A sandbox's variables, on real sandboxes. A real server opening what the SDK
// sealed is the proof that the format is right.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { changed, e2e, eventually, output, ready } from "./kit/index.ts";
import {
  defaultApp,
  ECHO,
  made,
  OTHER,
  received,
  recorder,
  secret,
} from "./kit/variables.ts";

e2e("a secret is a placeholder inside, and real at its host", async (t) => {
  const token = made();
  const sandbox = await t.sandbox({
    envVars: {
      TOKEN: secret(token),
      PORT: { value: "8080", secret: false },
    },
  });
  const placeholder = await output(sandbox, "printf %s \"$TOKEN\"");
  assert.equal(placeholder.length, token.length);
  assert.notEqual(placeholder, token);
  assert.equal(
    await output(sandbox, `env | grep -c -F '${token}' || true`),
    "0",
  );
  assert.equal(await received(sandbox, "TOKEN", token), "200");
  assert.equal(await output(sandbox, "printf %s \"$PORT\""), "8080");

  // Another host gets the placeholder, and not the secret.
  assert.equal(await received(sandbox, "TOKEN", placeholder, OTHER), "200");
  assert.equal(await received(sandbox, "TOKEN", token, OTHER), "401");
  const { vars } = await sandbox.env.list();
  assert.equal(vars["TOKEN"]?.secret, true);
  assert.equal(vars["PORT"]?.secret, false);
  assert.equal(vars["TOKEN"]?.generation, 1n);
  assert.equal(vars["PORT"]?.generation, 1n);
});

e2e("settings can point at other values, and $${{ stays text", async (t) => {
  const sandbox = await t.sandbox({
    envVars: {
      PORT: { value: "8080", secret: false },
      SELF: { value: "port-${{ self.PORT }}", secret: false },
      ESCAPED: { value: "$${{ self.PORT }}", secret: false },
    },
  });
  assert.equal(
    await output(sandbox, `printf '%s|%s' "$SELF" "$ESCAPED"`),
    "port-8080|${{ self.PORT }}",
  );
});

e2e(
  "a setting can point at another sandbox's setting, by its name",
  { sandboxes: 2 },
  async (t) => {
    const name = t.name("peer");
    await t.sandbox({
      name,
      envVars: { REGION: { value: "east", secret: false } },
    });
    const sandbox = await t.sandbox({
      envVars: {
        PEER: { value: `\${{ services.${name}.REGION }}`, secret: false },
      },
    });
    assert.equal(await output(sandbox, "printf %s \"$PEER\""), "east");
    const stored = (await sandbox.env.list()).vars["PEER"];
    assert.match(stored?.refs[0] ?? "", /^services\..+\.REGION$/);
  },
);

e2e("inUrl reaches the path and the query, and never a body", async (t) => {
  const token = made();
  const inUrl = made();
  // One number for the query check: the site's bytes depend on its seed.
  const number = String(1_000_000_000 + Math.floor(Math.random() * 1e8));
  const sandbox = await t.sandbox({
    envVars: {
      TOKEN: secret(token),
      IN_URL: { ...secret(inUrl), inUrl: true },
      SEED: { ...secret(number), inUrl: true },
    },
  });
  const path = (name: string, value: string) =>
    output(
      sandbox,
      `curl -s -m 20 -o /dev/null -w '%{http_code}' -u u:${value} "https://${ECHO}/basic-auth/u/$${name}"`,
    );
  assert.equal(await path("IN_URL", inUrl), "200");
  assert.equal(await path("TOKEN", token), "401");

  const bytes = await fetch(`https://${ECHO}/bytes/16?seed=${number}`);
  // An error page has a digest too: both answers must be the site's bytes.
  assert.equal(bytes.status, 200);
  const digest = createHash("sha256")
    .update(new Uint8Array(await bytes.arrayBuffer())).digest("hex");
  assert.equal(
    await output(
      sandbox,
      `curl -s -m 20 -o /tmp/bytes -w '%{http_code} ' "https://${ECHO}/bytes/16?seed=$SEED"; sha256sum < /tmp/bytes | cut -d' ' -f1`,
    ),
    `200 ${digest}`,
  );

  // Responses are masked, so the body is sent as bytes: the site answers with
  // them in base64, which shows what really arrived.
  const echoed = await output(
    sandbox,
    `{ printf x; head -c1 /dev/zero; printf %s "$IN_URL"; } > /tmp/body
     printf '%s\\n' "$IN_URL"
     curl -s -m 20 --data-binary @/tmp/body -H 'content-type: application/octet-stream' https://${ECHO}/anything | grep '"data"' | sed 's/.*base64,//; s/".*//'`,
  );
  const [placeholder = "", data = ""] = echoed.split("\n");
  assert.equal(
    Buffer.from(data, "base64").toString("utf8"),
    `x\0${placeholder}`,
  );
  assert.notEqual(placeholder, inUrl);
});

e2e("a secret does not travel over plain HTTP", async (t) => {
  const token = made();
  const sandbox = await t.sandbox({ envVars: { TOKEN: secret(token) } });
  const answer = await output(
    sandbox,
    `curl -s -m 20 -w ' %{http_code}' -u "u:$TOKEN" http://${ECHO}/basic-auth/u/${token} || true`,
  );
  // Refused on the way out: the host never got the request.
  assert.equal(
    answer.trim(),
    `https_required: ${ECHO} is reached over HTTPS only 403`,
  );
});

e2e("every form of allowed host works", async (t) => {
  const token = made();
  const sandbox = await t.sandbox();
  const change = await sandbox.env.setAll({
    PORTED: { value: token, allowedHosts: [`${ECHO}:443`] },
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
  await eventually(async () => {
    const hosts: string[] = [];
    for await (
      const event of t.beyond.envEvents.list(
        { sandboxId: sandbox.id },
        { action: "used" },
      )
    ) {
      if (event.key.startsWith("WILD")) {
        hosts.push(`${event.key} ${event.host}`);
      }
    }
    assert.deepEqual(hosts.toSorted(), [
      "WILD www.google.com",
      "WILD_PORT api.github.com",
    ]);
  });
});

for (const paused of [false, true]) {
  e2e(
    `a rotated secret needs no restart, ${paused ? "paused" : "running"}`,
    async (t) => {
      const first = made();
      const second = made();
      const sandbox = await t.sandbox({ envVars: { TOKEN: secret(first) } });
      const placeholder = await output(sandbox, "printf %s \"$TOKEN\"");
      if (paused) await sandbox.pause();
      const change = await sandbox.env.set("TOKEN", secret(second));
      assert.deepEqual(change.appliesNow, ["TOKEN"]);
      assert.deepEqual(change.appliesAtRestart, []);
      if (paused) {
        await sandbox.resume();
        await ready(sandbox);
      }
      // A change reaches a running sandbox within 10 seconds.
      await eventually(async () =>
        assert.equal(await received(sandbox, "TOKEN", second), "200")
      );
      assert.equal(
        await output(sandbox, "printf %s \"$TOKEN\""),
        placeholder,
      );
      assert.equal(await received(sandbox, "TOKEN", first), "401");
      assert.equal((await sandbox.env.list()).vars["TOKEN"]?.generation, 2n);
    },
  );
}

e2e("a changed setting says it needs a restart", async (t) => {
  const sandbox = await t.sandbox({
    envVars: { PORT: { value: "8080", secret: false } },
  });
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

e2e("two writers at once: one wins, one gets a conflict", async (t) => {
  const sandbox = await t.sandbox();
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
    const other = await t.client({ fetch: held }).sandboxes.connect(
      sandbox.id,
    );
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

e2e(
  "several written at once over one another's change: one wins",
  async (t) => {
    const sandbox = await t.sandbox();
    let waiting = 0;
    const gate = new EventEmitter();
    const both = once(gate, "both");
    const held: typeof fetch = async (input, init) => {
      if (init?.method === "PATCH") {
        if (++waiting === 2) gate.emit("both");
        await both;
      }
      return await fetch(input, init);
    };
    const writer = async (value: string) => {
      const other = await t.client({ fetch: held }).sandboxes.connect(
        sandbox.id,
      );
      return await other.env.setAll({ PORT: { value, secret: false } });
    };
    const results = await Promise.allSettled([writer("1"), writer("2")]);
    const lost = results.filter((r) => r.status === "rejected");
    assert.equal(lost.length, 1);
    const error: unknown = lost[0]?.reason;
    assert.ok(isBeyondError(error, "generation_conflict"), String(error));
    assert.match(error.message, / PORT /);
    const generation = async () =>
      (await sandbox.env.list()).vars["PORT"]?.generation;
    assert.equal(await generation(), 1n);
    await sandbox.env.setAll({ PORT: { value: "3", secret: false } });
    assert.equal(await generation(), 2n);
  },
);

e2e("a deleted name can be set again", async (t) => {
  const sandbox = await t.sandbox({ envVars: { PORTED: secret() } });
  await sandbox.env.delete("PORTED");
  await sandbox.env.delete("NEVER_SET");
  // Still listed, as deleted.
  assert.equal((await sandbox.env.list()).vars["PORTED"]?.revoked, true);
  const change = await sandbox.env.set("PORTED", secret());
  assert.deepEqual(change.appliesAtRestart, ["PORTED"]);
  const stored = (await sandbox.env.list()).vars["PORTED"];
  assert.equal(stored?.revoked, false);
});

e2e("a deleted name every object has can be set again", async (t) => {
  const sandbox = await t.sandbox();
  for (const name of ["constructor", "toString"]) {
    await sandbox.env.set(name, secret());
    await sandbox.env.delete(name);
    const change = await sandbox.env.set(name, secret());
    assert.deepEqual(change.appliesAtRestart, [name]);
  }
});

e2e("a secret cannot quietly become a setting", async (t) => {
  const sandbox = await t.sandbox({ envVars: { TOKEN: secret() } });
  await assert.rejects(
    sandbox.env.set("TOKEN", { value: "plain", secret: false }),
    (e) => isBeyondError(e, "would_expose"),
  );
  await sandbox.env.delete("TOKEN");
  const exposed = await sandbox.env.set("TOKEN", {
    value: "plain",
    secret: false,
  });
  assert.deepEqual(exposed.appliesAtRestart, ["TOKEN"]);
});

e2e("widening where a secret may go is told", async (t) => {
  const sandbox = await t.sandbox({ envVars: { TOKEN: secret() } });
  const allowedHosts = [ECHO, "postman-echo.com"] as const;
  const widened = await sandbox.env.set("TOKEN", {
    value: made(),
    allowedHosts,
  });
  const [warning] = widened.warnings;
  assert.equal(warning?.code, "allowed_hosts_widened");
  assert.match(warning.message, /postman-echo\.com/);
  const url = await sandbox.env.set("TOKEN", {
    value: made(),
    allowedHosts,
    inUrl: true,
  });
  assert.equal(url.warnings[0]?.code, "in_url_enabled");
});

for (
  const [what, code, name, value] of [
    ["a reserved name", "env_name_reserved", "_PLAT_X", "1"],
    ["an unknown reference", "refs_invalid", "BAD", "${{ nope.X }}"],
  ] as const
) {
  e2e(`${what} is refused with its own type`, async (t) => {
    const sandbox = await t.sandbox();
    await assert.rejects(
      sandbox.env.set(name, { value, secret: false }),
      (e) => isBeyondError(e, code),
    );
  });
}

e2e("too many bytes of variables are refused", async (t) => {
  const sandbox = await t.sandbox();
  const large = { value: "large ".repeat(10_000), secret: false } as const;
  await assert.rejects(
    sandbox.env.setAll({ A: large, B: large, C: large }),
    (e) => isBeyondError(e, "env_too_large"),
  );
});

e2e("create refuses a reserved name", async (t) => {
  await assert.rejects(
    t.sandbox({ envVars: { _PLAT_X: { value: "1", secret: false } } }),
    (e) => isBeyondError(e, "env_name_reserved"),
  );
});

e2e(
  "a fork keeps the variables and can replace each one",
  { sandboxes: 2 },
  async (t) => {
    const kept = made();
    const replaced = made();
    const sandbox = await t.sandbox({
      envVars: { KEPT: secret(kept), SWAPPED: secret() },
    });
    await using forks = await sandbox.fork({
      ttlSeconds: 600,
      envVars: {
        SWAPPED: secret(replaced),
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
  },
);

e2e(
  "a start from a snapshot or a template has no variables",
  { sandboxes: 2 },
  async (t) => {
    const sandbox = await t.sandbox({ envVars: { TOKEN: secret() } });
    const template = t.name("vars");
    const snapshot = await sandbox.snapshot({ template });
    for (const source of [{ snapshotId: snapshot.id }, { template }]) {
      await using copy = await t.sandbox(source);
      assert.deepEqual((await copy.env.list()).vars, {});
    }
  },
);

e2e("sealed values never cross the wire in the clear", async (t) => {
  const sandbox = await t.sandbox();
  const { fetch: recording, sent } = recorder();
  const hidden = made();
  const setting = made();
  const watched = await t.client({ fetch: recording }).sandboxes.connect(
    sandbox.id,
  );
  await watched.env.setAll({
    SEALED: secret(hidden),
    ALSO: { value: setting, secret: false },
  });
  const bodies = sent.map((request) => request.body).join("\n");
  assert.ok(bodies.includes("\"sealed\""));
  for (const value of [hidden, setting]) {
    assert.ok(!bodies.includes(value));
    assert.ok(!bodies.includes(Buffer.from(value).toString("base64")));
  }
});

e2e("a warning this version does not know is passed on", async (t) => {
  const source = await t.sandbox();
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      return init?.method === "PATCH"
        ? await changed(response, () => ({
          warnings: [{ code: "new_word", key: "A", message: "new advice" }],
        }))
        : response;
    },
  }).sandboxes.connect(source.id);
  const { warnings } = await sandbox.env.setAll({
    A: { value: "1", secret: false },
  });
  assert.deepEqual(warnings, [
    { code: "unknown", apiCode: "new_word", key: "A", message: "new advice" },
  ]);
});

e2e("version numbers above 2^53 stay exact", async (t) => {
  const sandbox = await t.sandbox({
    envVars: { PORT: { value: "1", secret: false } },
  });
  // Odd and above 2^53: it has no exact double.
  const big = 9_007_199_254_740_993n;
  const bodies: string[] = [];
  // The API only takes the next number, so it cannot be made to store a large
  // one. Its real answers are given large numbers, as text so as not to round.
  const through = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const env = url.pathname.endsWith("/env/PORT")
        || url.pathname.endsWith("/env");
      if (typeof init?.body === "string" && env) bodies.push(init.body);
      const response = await fetch(input, init);
      if (!env) return response;
      const body = await response.text();
      return new Response(
        body
          .replace(/"generation":1(?![0-9])/, `"generation":${big - 1n}`)
          .replace(/"next_generation":"2"/, `"next_generation":"${big + 2n}"`),
        response,
      );
    },
  }).sandboxes.connect(sandbox.id);
  assert.equal((await through.env.list()).vars["PORT"]?.generation, big - 1n);
  await assert.rejects(
    through.env.set("PORT", { value: "2", secret: false }),
    (e) =>
      isBeyondError(e, "generation_conflict")
      && e.nextGeneration === big + 2n,
  );
  // The whole number, wherever each language puts the field.
  assert.match(bodies.at(-1) ?? "", new RegExp(`"generation":${big}[,}]`));
});

e2e(
  "a running sandbox's own writes take a group value, a reference and a URL secret",
  async (t) => {
    const appId = await defaultApp(t.beyond);
    const group = t.name("env");
    const shared = made();
    await t.beyond.envGroups.replace(
      group,
      { SHARED: secret(shared) },
      { appId },
    );
    const inUrl = made();
    const sandbox = await t.sandbox({
      appId,
      envVars: { PORT: { value: "8080", secret: false } },
    });
    // Several at once, then one at a time: two different routes.
    await sandbox.env.setAll({
      TEAM: { from: `groups.${group}.SHARED` },
      SELF: { value: "port-${{ self.PORT }}", secret: false },
      IN_URL: { ...secret(inUrl), inUrl: true },
    });
    await sandbox.env.set("ONE_TEAM", { from: `groups.${group}.SHARED` });
    await sandbox.env.set("ONE_SELF", {
      value: "one-${{ self.PORT }}",
      secret: false,
    });
    await sandbox.env.set("ONE_URL", { ...secret(), inUrl: true });
    const { vars } = await sandbox.env.list();
    for (const name of ["IN_URL", "ONE_URL"]) {
      const url = vars[name];
      assert.ok(url?.secret === true && url.inUrl, name);
    }
    for (const name of ["SELF", "ONE_SELF"]) {
      assert.deepEqual(vars[name]?.refs, ["self.PORT"], name);
    }
    for (const name of ["TEAM", "ONE_TEAM"]) {
      assert.match(vars[name]?.from ?? "", /^groups\.[a-z0-9]+\.SHARED$/);
    }
    await sandbox.restart();
    await ready(sandbox);
    assert.equal(
      await output(sandbox, `printf '%s|%s' "$SELF" "$ONE_SELF"`),
      "port-8080|one-8080",
    );
    assert.equal(await received(sandbox, "TEAM", shared), "200");
    assert.equal(await received(sandbox, "ONE_TEAM", shared), "200");
    assert.equal(
      await output(
        sandbox,
        `curl -s -m 20 -o /dev/null -w '%{http_code}' -u u:${inUrl} "https://${ECHO}/basic-auth/u/$IN_URL"`,
      ),
      "200",
    );
  },
);

e2e(
  "a program that was already running uses a rotated secret on its next request",
  async (t) => {
    const first = made();
    const second = made();
    const sandbox = await t.sandbox({ envVars: { TOKEN: secret(first) } });
    // It holds its environment from before the change, and asks once.
    const job = await sandbox.jobs.start("sh", [
      "-c",
      `while [ ! -e /tmp/go ]; do sleep 0.2; done; curl -s -m 20 -o /dev/null -w '%{http_code}' -u "u:$TOKEN" https://${ECHO}/basic-auth/u/${second}`,
    ]);
    await sandbox.env.set("TOKEN", secret(second));
    // The documented time for a change to reach a running sandbox.
    await sleep(10_000);
    await sandbox.files.write("/tmp/go", "");
    const { stdout } = await job.collect({ encoding: "utf8" });
    assert.equal(stdout, "200");
  },
);

e2e("a deleted variable is gone inside after a restart", async (t) => {
  const sandbox = await t.sandbox({
    envVars: {
      KEPT: { value: "kept", secret: false },
      GONE: { value: "gone", secret: false },
      TOKEN: secret(),
    },
  });
  const names = () =>
    output(sandbox, "env | grep -Eo '^(KEPT|GONE|TOKEN)' | sort | xargs");
  assert.equal(await names(), "GONE KEPT TOKEN");
  await sandbox.env.delete("GONE");
  await sandbox.env.delete("TOKEN");
  await sandbox.restart();
  await ready(sandbox);
  assert.equal(await names(), "KEPT");
});

/** Sends the first `times` sealed writes as if sealed to a key since replaced. */
function staleKey(times: number, sent: { count: number }): typeof fetch {
  return async (input, init) => {
    const body = init?.body;
    if (typeof body !== "string" || !body.includes("\"sealed\":")) {
      return await fetch(input, init);
    }
    sent.count++;
    // The key's ID is in two places; the API goes by the one inside `sealed`.
    return await fetch(input, {
      ...init,
      body: sent.count > times
        ? body
        : body.replace(/"(kid|key_id)":"[^"]*"/g, `"$1":"${"0".repeat(16)}"`),
    });
  };
}

e2e(
  "a write sealed to a replaced key is sealed again once, then key_changed",
  async (t) => {
    const sandbox = await t.sandbox();
    const through = async (times: number) => {
      const sent = { count: 0 };
      const beyond = t.client({ fetch: staleKey(times, sent) });
      return { sent, handle: await beyond.sandboxes.connect(sandbox.id) };
    };
    const first = await through(1);
    await first.handle.env.set("ONCE", secret());
    assert.equal(first.sent.count, 2);
    const always = await through(Infinity);
    await assert.rejects(
      always.handle.env.set("NEVER", secret()),
      (e) => isBeyondError(e, "key_changed"),
    );
    assert.equal(always.sent.count, 2);
    const { vars } = await sandbox.env.list();
    assert.deepEqual(Object.keys(vars), ["ONCE"]);
  },
);
