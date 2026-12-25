import { type ErrorOf, isBeyondError } from "@beyond.dev/sdk";
// A refusal TypeScript makes before the call returns.
import assert from "node:assert/strict";
import { PYTHON } from "./mode.ts";

/**
 * `work` throws at once. A Python call is answered over a pipe, so there it is
 * the answer that fails.
 */
export async function atOnce(
  work: () => unknown,
  expected: (error: unknown) => boolean,
): Promise<void> {
  if (PYTHON) await assert.rejects(async () => await work(), expected);
  else assert.throws(work, expected);
}

/**
 * The `wait_timeout` that `work` gave up with, on a request that makes
 * something and whose answer never came: it says how to repeat it.
 */
export async function lostAnswer(
  work: Promise<unknown>,
): Promise<ErrorOf<"wait_timeout"> & { readonly idempotencyKey: string }> {
  const error = await gaveUp(work);
  const { idempotencyKey } = error;
  assert.ok(idempotencyKey !== undefined, error.message);
  assert.ok(error.message.includes(idempotencyKey), error.message);
  return Object.assign(error, { idempotencyKey });
}

/** The `wait_timeout` that `work` gave up with. */
export async function gaveUp(
  work: Promise<unknown>,
): Promise<ErrorOf<"wait_timeout">> {
  try {
    await work;
  } catch (error) {
    if (isBeyondError(error, "wait_timeout")) return error;
    throw error;
  }
  throw new Error("it did not time out");
}
