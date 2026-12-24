import {
  type AgentTool,
  agentTools,
  type ToolFailure,
} from "@beyond.dev/sdk/tools";
import assert from "node:assert/strict";
import { e2e, field, inside, output, setting } from "./kit/index.ts";

/** A tool's answer, failing the test when it is a failure. */
async function done<T extends object>(
  answer: Promise<T | ToolFailure>,
): Promise<T> {
  const got = await answer;
  if (isFailure(got)) assert.fail(JSON.stringify(got));
  return got;
}

function isFailure(got: object): got is ToolFailure {
  return "error" in got;
}

async function refused(answer: Promise<object>, kind: string): Promise<string> {
  const got = await answer;
  const error = field(got, "error");
  assert.equal(field(error, "kind"), kind, JSON.stringify(got));
  return String(field(error, "detail"));
}

e2e("a model's tools do their work in the sandbox", async (t) => {
  const sandbox = await t.sandbox();
  const tools = agentTools(sandbox, { timeoutMs: 60_000 });
  const byName: readonly AgentTool[] = Object.values(tools);
  assert.deepEqual(byName.map((each) => each.name), [
    "exec",
    "read_file",
    "write_file",
    "edit_file",
    "list_dir",
    "search",
  ]);

  const path = "/workspace/app/main.py";
  await done(tools.write_file.run({ path, content: "print('héllo')\n" }));
  assert.equal(await output(sandbox, `cat ${path}`), "print('héllo')");
  const ran = await done(
    tools.exec.run({ command: `python3 ${path}; exit 3` }),
  );
  assert.equal(ran.exit_code, 3);
  assert.equal(ran.stdout, "héllo\n");

  // A page ends between characters, and the next goes on from there.
  const first = await done(tools.read_file.run({ path, max: 9 }));
  assert.equal(first.eof, false);
  const rest = await done(
    tools.read_file.run({ path, offset: first.next_offset }),
  );
  assert.equal(first.content + rest.content, "print('héllo')\n");
  assert.equal(first.encoding, "utf8");
  assert.equal(rest.eof, true);

  const edit = { path, old_str: "héllo", new_str: "$& bye" };
  assert.equal((await done(tools.edit_file.run(edit))).replacements, 1);
  assert.equal(await output(sandbox, `cat ${path}`), "print('$& bye')");
  await refused(tools.edit_file.run(edit), "invalid_request");
  // Read before the edit: the version is old now.
  await refused(
    tools.write_file.run({ path, content: "x", if_version: rest.version }),
    "conflict",
  );
  await refused(
    tools.write_file.run({ path, content: "x", create_only: true }),
    "conflict",
  );
  assert.equal(await output(sandbox, `cat ${path}`), "print('$& bye')");

  const current = await done(tools.read_file.run({ path }));
  assert.match(current.version ?? "", /^[0-9a-f]+$/);
  await done(
    tools.write_file.run({
      path,
      content: "print('$& bye')",
      if_version: current.version,
    }),
  );
  await inside(sandbox, "touch /workspace/app/.hidden");
  const listed = await done(tools.list_dir.run({ path: "/workspace/app" }));
  assert.deepEqual(listed.entries.map((entry) => entry.name), ["main.py"]);
  const found = await done(
    tools.search.run({ pattern: "bye", path: "/workspace" }),
  );
  assert.deepEqual(found.hits.map((hit) => [hit.path, hit.line]), [[path, 1]]);

  // Bounded, and said so.
  const long = await done(
    tools.exec.run({
      command: "echo start; head -c 3000000 /dev/zero | tr '\\0' a; echo end",
    }),
  );
  assert.equal(long.stdout_truncated, true);
  assert.ok(long.stdout.length < 66_000, String(long.stdout.length));
  assert.ok(long.stdout.startsWith("start\n"));
  assert.ok(long.stdout.endsWith("end\n"));
  await inside(sandbox, "head -c 200000 /dev/zero | tr '\\0' a > /tmp/big");
  const page = await done(tools.read_file.run({ path: "/tmp/big" }));
  assert.equal(page.bytes, 131_072);
  assert.equal(page.eof, false);

  // Mistakes are answers. The model can only shorten the time limit.
  for (const each of byName) {
    await refused(each.run({ nonsense: 1 }), "invalid_request");
    await refused(each.run(null), "invalid_request");
  }
  await refused(tools.read_file.run({ path: "/nope" }), "not_found");
  await refused(tools.search.run({ pattern: "(" }), "invalid_query");
  const short = agentTools(sandbox, { timeoutMs: 2000 });
  const since = Date.now();
  await refused(
    short.exec.run({ command: "sleep 30", timeout_ms: 60_000 }),
    "timeout",
  );
  assert.ok(Date.now() - since < 20_000);

  const everything = await done(
    tools.exec.run({ command: "env; cat /proc/1/environ" }),
  );
  const { token } = await sandbox.execToken();
  for (const secret of [setting("BEYOND_API_KEY"), token.reveal()]) {
    assert.ok(!everything.stdout.includes(secret), "a credential was shown");
  }
});

e2e("a folder and readOnly hold a model in", async (t) => {
  const sandbox = await t.sandbox();
  await inside(
    sandbox,
    `mkdir -p /workspace/in/sub /workspace/out &&
     echo needle > /workspace/out/secret.txt && echo hay > /workspace/in/sub/a &&
     ln -s /workspace/out/secret.txt /workspace/in/file-link &&
     ln -s /workspace/out /workspace/in/dir-link`,
  );
  const tools = agentTools(sandbox, { folder: "/workspace/in" });
  assert.equal("exec" in tools, false);
  assert.equal(
    (await done(tools.read_file.run({ path: "sub/a" }))).content,
    "hay\n",
  );
  for (
    const path of [
      "/workspace/out/secret.txt",
      "../out/secret.txt",
      "file-link",
      "dir-link/secret.txt",
      "sub/../../out/secret.txt",
    ]
  ) {
    await refused(tools.read_file.run({ path }), "permission_denied");
    await refused(
      tools.write_file.run({ path, content: "changed" }),
      "permission_denied",
    );
    await refused(
      tools.edit_file.run({ path, old_str: "needle", new_str: "x" }),
      "permission_denied",
    );
  }
  await refused(tools.list_dir.run({ path: "dir-link" }), "permission_denied");
  await refused(
    tools.search.run({ pattern: "needle", path: "dir-link" }),
    "permission_denied",
  );
  // A search and a listing of the folder do not go through its links.
  const found = await done(tools.search.run({ pattern: "needle" }));
  assert.deepEqual(found.hits, []);
  const listed = await done(tools.list_dir.run({ path: "." }));
  assert.deepEqual(listed.entries.map((entry) => entry.name), [
    "dir-link",
    "file-link",
    "sub",
  ]);
  assert.equal(
    await output(sandbox, "cat /workspace/out/secret.txt"),
    "needle",
  );

  const reading = agentTools(sandbox, { readOnly: true });
  assert.deepEqual(Object.keys(reading), ["read_file", "list_dir", "search"]);
});
