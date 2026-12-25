// A test that cannot run against the SDK under test says why, and is counted.
import { AsyncLocalStorage } from "node:async_hooks";

export interface Skip {
  reason?: string;
}

/** The running test's. */
export const skipping = new AsyncLocalStorage<Skip>();

export class Skipped extends Error {}

/** The test is reported as skipped, even if something catches what this throws. */
export function skip(reason: string): never {
  const test = skipping.getStore();
  if (test !== undefined) test.reason ??= reason;
  throw new Skipped(reason);
}
