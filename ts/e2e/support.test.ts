// Asking Beyond's staff. No test here sends a message: every one is refused
// before anything is queued, for a message with nothing in it.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e } from "./kit/index.ts";

/** Only spaces: the last thing the API looks at before it sends. */
const BLANK = "   ";

e2e(
  "each limit a refusal names is one support takes",
  { sandboxes: 0 },
  async ({ beyond }) => {
    for (const limit of [
      "active_sandboxes",
      "active_apps",
      "volumes",
      "volume_gib",
    ]) {
      await assert.rejects(
        beyond.supportRequests.create(BLANK, { limit, requested: 1 }),
        (e) => isBeyondError(e, "bad_input") && /plain text/.test(e.message),
        limit,
      );
    }
    // A name it cannot raise is turned down for itself, not for the message.
    await assert.rejects(
      beyond.supportRequests.create(BLANK, { limit: "e2e_no_such_limit" }),
      (e) => isBeyondError(e, "bad_input") && !/plain text/.test(e.message),
    );
  },
);
