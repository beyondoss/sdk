// Turns an error answer of the API into a BeyondError.
import { BeyondError, type ErrorCode } from "../errors.js";
import { failWith, hinted } from "./fail.js";
import { hints } from "./hints.js";
import { count, record, text } from "./json.js";

function isCode(value: string): value is ErrorCode {
  return Object.hasOwn(hints, value);
}

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return "unauthenticated";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 429:
      return "rate";
    case 503:
      return "unavailable";
    case 504:
      return "timeout";
    default:
      return status >= 500 ? "internal" : "protocol";
  }
}

/** Refusals of a variable that can arrive as `code: sentence`. */
const prefixed: ReadonlySet<string> = new Set([
  "allowed_hosts_invalid",
  "allowed_hosts_required",
  "env_name_reserved",
  "from_with_fields",
  "generation_conflict",
  "generation_invalid",
  "generation_required",
  "in_url_invalid",
  "key_changed",
  "refs_invalid",
  "secret_in_setting",
  "value_not_sealed",
  "would_expose",
]);

/**
 * Create and fork answer `bad_input` or `conflict` and name the
 * real code at the start of the message.
 */
function envCode(
  code: string | undefined,
  message: string,
): string | undefined {
  if (code !== "bad_input" && code !== "conflict") return code;
  const named = /^([a-z_]+): /.exec(message)?.[1];
  return named !== undefined && prefixed.has(named) ? named : code;
}

export function apiError(
  status: number,
  body: unknown,
  requestId: string | undefined,
): BeyondError {
  const outer = record(body);
  const fields = outer["error"] === undefined ? outer : record(outer["error"]);
  const message = text(fields["message"]) ?? `The API answered ${status}.`;
  const apiCode = envCode(text(fields["code"]), message);
  const details = record(fields["cause"]);
  const options = { status, requestId, cause: fields["cause"] };

  const internal = apiCode === "internal"
    || (apiCode === undefined && codeForStatus(status) === "internal");
  if (internal) {
    // Support needs it, and a printed message is what gets sent to them.
    const asked = requestId === undefined ? "" : ` Request ID: ${requestId}.`;
    return new BeyondError("internal", message + asked, options);
  }
  if (apiCode === undefined) {
    return new BeyondError(codeForStatus(status), message, options);
  }
  if (!isCode(apiCode)) {
    return failWith("unknown", message, { apiCode }, options);
  }
  switch (apiCode) {
    case "plan_limit":
      return failWith(apiCode, message, {
        limit: text(details["limit"]),
        max: count(details["max"]),
        used: count(details["used"]),
        payCents: count(details["pay_cents"]),
        nextMax: count(details["next_max"]),
      }, options);
    case "volume_in_use":
      return failWith(apiCode, message, {
        volumeId: text(details["volume_id"]) ?? "",
        sandboxId: text(details["sandbox_id"]) ?? "",
      }, options);
    case "conflict": {
      const connectionId = text(details["connection_id"]);
      if (connectionId !== undefined) {
        return hinted(
          failWith(apiCode, `${message} Connection ${connectionId}.`, {
            connectionId,
          }, options),
          "Check the connection and its cloud trust policy before creating again.",
        );
      }
      const volumeId = text(details["volume_id"]);
      if (volumeId === undefined) break;
      return hinted(
        failWith(apiCode, message, { volumeId }, options),
        "Pick another name, or reach the volume that has this one with Volume.get(volumeId).",
      );
    }
    case "generation_conflict": {
      const next = text(details["next_generation"]);
      return failWith(apiCode, message, {
        key: undefined,
        nextGeneration: next === undefined ? undefined : BigInt(next),
      }, options);
    }
    case "snapshot_in_use":
      return failWith(apiCode, message, {
        sandboxes: count(details["sandboxes"]) ?? 0,
      }, options);
    case "snapshot_tagged":
      // The API sends how many; `snapshot.delete()` adds the names.
      return failWith(apiCode, message, { tags: [] }, options);
    case "build_in_progress":
      return failWith(apiCode, message, {
        builds: count(details["builds"]) ?? 0,
      }, options);
  }
  return new BeyondError(apiCode, message, options);
}
