import {
  BeyondError,
  type ErrorCode,
  type ErrorDetails,
  isBeyondError,
} from "../errors.js";

/** An error with its code's fields, ready to throw. */
export function failWith<C extends ErrorCode>(
  code: C,
  message: string,
  fields: ErrorDetails[C],
  options?: ConstructorParameters<typeof BeyondError>[2],
): BeyondError {
  return Object.assign(new BeyondError(code, message, options), fields);
}

/** `error` with the next step of this case, where its code's is too broad. */
export function hinted(error: BeyondError, hint: string): BeyondError {
  return Object.assign(error, { hint });
}

/** A conflict over one variable, with its name: the API puts it in a sentence. */
export function conflictOver(key: string, error: unknown): unknown {
  return isBeyondError(error, "generation_conflict")
    ? Object.assign(error, { key })
    : error;
}

/** How much of the end of its output a failed command's error carries. */
export const TAIL_BYTES = 4096;

/** The end of `bytes` as text, not starting inside a character. */
export function tailOf(bytes: Uint8Array): string {
  let from = Math.max(0, bytes.length - TAIL_BYTES);
  while (from > 0 && ((bytes[from] ?? 0) & 0xc0) === 0x80) from += 1;
  return new TextDecoder().decode(bytes.subarray(from));
}
