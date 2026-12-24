// Reads what the API shows of stored variables: never a value.
import type { EnvEntry, EnvWarning } from "../env.js";
import { BeyondError } from "../errors.js";
import { defined, oneOf, record, text } from "./json.js";

function unreadable(): BeyondError {
  return new BeyondError(
    "protocol",
    "The API's answer about variables is not in the expected shape.",
  );
}

/** A number, or the digits `parseExact` keeps for a long one. */
function generationOf(value: unknown): bigint {
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  throw unreadable();
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown) => typeof item === "string")
    : [];
}

function entryOf(wire: unknown): EnvEntry {
  const meta = record(wire);
  const secret = meta["secret"];
  if (typeof secret !== "boolean") throw unreadable();
  const updatedAt = text(meta["updated_at"]);
  const stored = defined({
    generation: generationOf(meta["generation"]),
    updatedAt: updatedAt === undefined ? undefined : new Date(updatedAt),
    revoked: meta["revoked"] === true,
    from: text(meta["from"]),
    refs: strings(meta["refs"]),
  });
  return secret
    ? {
      ...stored,
      secret,
      allowedHosts: strings(meta["allowed_hosts"]),
      inUrl: meta["in_url"] === true,
    }
    : { ...stored, secret };
}

export function varsOf(wire: unknown): Readonly<Record<string, EnvEntry>> {
  if (typeof wire !== "object" || wire === null) throw unreadable();
  return Object.fromEntries(
    Object.entries(record(wire)).map(([name, meta]) => [name, entryOf(meta)]),
  );
}

export function warningsOf(wire: unknown): readonly EnvWarning[] {
  if (!Array.isArray(wire)) return [];
  return wire.map((item: unknown): EnvWarning => {
    const warning = record(item);
    const apiCode = text(warning["code"]) ?? "";
    const code = oneOf(["in_url_enabled", "allowed_hosts_widened"], apiCode);
    const about = {
      key: text(warning["key"]) ?? "",
      message: text(warning["message"]) ?? "",
    };
    return code === "unknown"
      ? { code, apiCode, ...about }
      : { code, ...about };
  });
}
