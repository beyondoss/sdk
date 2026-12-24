// How everything a test makes is marked, so that it can be found again.
import { randomBytes } from "node:crypto";

/** Starts every name and label of this repo's tests. */
export const PREFIX = "e2e-";

/** Labels of a test's sandboxes. `RUN_LABEL` alone says "made by this repo". */
export const RUN_LABEL = "sdk-e2e";
export const TEST_LABEL = "sdk-e2e-test";

/** A sandbox a test makes is gone by itself after this, at the latest. */
export const TTL_SECONDS = 600;
export const LONGEST_TTL_SECONDS = 900;

/** The second a run started and some luck, e.g. `tb2k1x-9f3a`. */
export const run = `${Math.floor(Date.now() / 1000).toString(36)}-${
  randomBytes(2).toString("hex")
}`;
