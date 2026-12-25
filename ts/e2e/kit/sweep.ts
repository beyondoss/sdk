// Removes what a killed run left: only what carries this repo's test marks, and
// only once it is an hour old. `--run <id>` removes that one run's at any age.
//
//   mise run e2e:sweep -- [--run <id>]
import { Beyond } from "@beyond.dev/sdk";
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  deleteGroup,
  deleteSandbox,
  deleteSnapshot,
  deleteTemplate,
  deleteVolume,
} from "./ledger.ts";
import { PREFIX, RUN_LABEL } from "./names.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const { values } = parseArgs({ options: { run: { type: "string" } } });
const beyond = new Beyond();
const hourAgo = Date.now() - 3_600_000;
const RUN_NAME = new RegExp(`^${PREFIX}([0-9a-z]{6})-([0-9a-f]{4})-`);
/** No run is older than the kit. */
const FIRST_RUN = Date.UTC(2026, 11, 1);

/**
 * Whether a test run made this and is over: `e2e-<run's second, base 36>-<luck>-`.
 * A name of someone's own that only begins alike, such as `e2e-data`, is not one.
 */
function stale(name: string): boolean {
  const [, second = "", luck = ""] = RUN_NAME.exec(name) ?? [];
  if (second === "") return false;
  if (values.run !== undefined) return `${second}-${luck}` === values.run;
  const madeAt = Number.parseInt(second, 36) * 1000;
  return madeAt > FIRST_RUN && madeAt < hourAgo;
}

const failed: unknown[] = [];
async function remove(what: string, work: Promise<void>): Promise<void> {
  try {
    await work;
    console.log(`removed ${what}`);
  } catch (error) {
    failed.push(error);
    console.error(`could not remove ${what}:`, error);
  }
}

// Sandboxes first: they hold on to snapshots and groups.
for await (const sandbox of beyond.sandboxes.list()) {
  const run = sandbox.state.labels[RUN_LABEL];
  if (run === undefined) continue;
  const old = values.run === undefined
    ? sandbox.state.createdAt.getTime() < hourAgo
    : run === values.run;
  if (old) {
    await remove(
      `sandbox ${sandbox.id}`,
      deleteSandbox(beyond, sandbox.id),
    );
  }
}
for await (const volume of beyond.volumes.list()) {
  if (volume.name !== null && stale(volume.name)) {
    await remove(`volume ${volume.name}`, deleteVolume(beyond, volume.id));
  }
}
for await (const snapshot of beyond.snapshots.list()) {
  if (snapshot.template !== undefined && stale(snapshot.template)) {
    await remove(
      `snapshot ${snapshot.id}`,
      deleteSnapshot(beyond, snapshot.id),
    );
  }
}
for await (const template of beyond.templates.list()) {
  if (stale(template.name)) {
    await remove(
      `template ${template.name}`,
      deleteTemplate(beyond, template.id),
    );
  }
}
async function* apps() {
  let after: string | undefined;
  do {
    const page = await beyond.api.GET("/v1/apps", {
      params: { query: after === undefined ? {} : { after } },
    });
    yield* page.data;
    after = page.has_more ? page.next_page : undefined;
  } while (after !== undefined);
}
for await (const app of apps()) {
  for (const group of await beyond.envGroups.list({ appId: app.id })) {
    if (stale(group.name)) {
      await remove(
        `group ${group.name}`,
        deleteGroup(beyond, app.id, group.name),
      );
    }
  }
}
if (failed.length > 0) process.exitCode = 1;
