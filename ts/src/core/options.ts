// Unknown options are refused before anything is sent: a misspelt one would
// otherwise do something else, without a word.
import type { CallOptions, PageOptions, WaitingOptions } from "../common.js";
import { BeyondError } from "../errors.js";
import type { Outbound } from "../network.js";
import { record } from "./json.js";

type KeyOf<T> = T extends unknown ? keyof T : never;

/**
 * Every key of `T`. Written out as a record, so it fails to compile when a key
 * is missing from it, and when it names one that `T` does not have.
 */
export type Keys<T> = Readonly<Record<KeyOf<T>, true>>;

export const callKeys: Keys<CallOptions> = { signal: true };

export const waitingKeys: Keys<WaitingOptions> = {
  ...callKeys,
  waitTimeoutMs: true,
};

export const pageKeys: Keys<PageOptions> = {
  ...callKeys,
  after: true,
  limit: true,
};

/** `bad_input` unless `options` is an object with these keys only. */
export function checkOptions(
  what: string,
  options: unknown,
  keys: Readonly<Record<string, true>>,
): void {
  const list = () => Object.keys(keys).join(", ");
  if (
    typeof options !== "object" || options === null || Array.isArray(options)
  ) {
    throw new BeyondError(
      "bad_input",
      `${what} takes an object with any of: ${list()}.`,
    );
  }
  // Inherited ones too, so that a signal passed as the options is caught.
  for (const key in options) {
    if (!Object.hasOwn(keys, key)) {
      throw new BeyondError(
        "bad_input",
        `${what} does not know ${JSON.stringify(key)}. It takes: ${list()}.`,
      );
    }
  }
}

/** An empty set of labels is refused likewise. */
export function checkLabels(given: unknown): void {
  if (
    typeof given === "object" && given !== null
    && Object.keys(given).length === 0
  ) {
    throw new BeyondError(
      "bad_input",
      "labels is empty. Leave it out to list every sandbox.",
    );
  }
}

/** An empty filter is refused: the API would read it as no filter at all. */
export function checkFilter(name: string, given: unknown): void {
  if (Array.isArray(given) && given.length === 0) {
    throw new BeyondError(
      "bad_input",
      `${name} is an empty list. Leave it out for the default ones.`,
    );
  }
}

const outboundKeys: Keys<Outbound> = { mode: true, allow: true };

/** An IPv4 or IPv6 address, or a CIDR. The API judges it further. */
const ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:.]*)(\/\d{1,3})?$/i;

export function checkOutbound(outbound: unknown): void {
  checkOptions("outbound", outbound, outboundKeys);
  const { allow } = record(outbound);
  if (!Array.isArray(allow)) return;
  for (const entry of allow) {
    if (typeof entry !== "string" || !ADDRESS.test(entry)) {
      throw new BeyondError(
        "outbound_entry_invalid",
        `outbound.allow takes IP addresses and CIDRs, not ${
          JSON.stringify(entry)
        }. For a host name, give a secret an allowedHosts.`,
      );
    }
  }
}

/** A program and its arguments, as strings: none of them is parsed. */
export function checkCommand(command: unknown, args: unknown): void {
  if (typeof command !== "string" || command === "") {
    throw new BeyondError(
      "bad_input",
      "command must be the program to run, as a non-empty string.",
    );
  }
  if (
    !Array.isArray(args) || !args.every((arg) => typeof arg === "string")
  ) {
    throw new BeyondError(
      "bad_input",
      "args must be a list of strings, one for each argument.",
    );
  }
}
