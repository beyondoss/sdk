// The one way a test waits.
import { setTimeout as sleep } from "node:timers/promises";
import { Skipped } from "./skip.ts";

/**
 * Runs `check` until it stops throwing, and gives its value. Past `within`
 * milliseconds it fails with what was seen last.
 *
 * @example
 * await eventually(async () => assert.equal(await read(), "done"));
 */
export async function eventually<T>(
  check: () => T | Promise<T>,
  { within = 30_000, every = 250 } = {},
): Promise<T> {
  for (const deadline = Date.now() + within;;) {
    try {
      return await check();
    } catch (error) {
      if (error instanceof Skipped) throw error;
      if (Date.now() + every > deadline) {
        const seen = error instanceof Error ? error.message : String(error);
        throw new Error(`Not true after ${within} ms. Last seen: ${seen}`, {
          cause: error,
        });
      }
    }
    await sleep(every);
  }
}
