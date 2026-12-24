import { BeyondError, type ErrorCode, type ErrorDetails } from "../errors.js";

/** An error with its code's fields, ready to throw. */
export function failWith<C extends ErrorCode>(
  code: C,
  message: string,
  fields: ErrorDetails[C],
  options?: { status?: number | undefined; cause?: unknown },
): BeyondError {
  return Object.assign(new BeyondError(code, message, options), fields);
}

/** For a part of the approved shape that this version does not have yet. */
export function notBuilt(what: string): never {
  throw new BeyondError(
    "not_implemented",
    `${what} is not built yet in this version of the SDK.`,
  );
}
