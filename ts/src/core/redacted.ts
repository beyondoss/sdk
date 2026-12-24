import type { Redacted } from "../common.js";

const hidden = "[redacted]";

/** Holds a secret so that printing, logging or serialising it shows nothing. */
export function redact(secret: string): Redacted {
  return Object.freeze({
    reveal: () => secret,
    toString: () => hidden,
    toJSON: () => hidden,
    [Symbol.for("nodejs.util.inspect.custom")]: () => hidden,
  });
}
