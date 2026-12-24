// Reads what the API shows of stored variables: never a value.
import type {
  EnvEntry,
  EnvGroup,
  EnvGroupSummary,
  EnvWarning,
} from "../env.js";
import { BeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type { components } from "../generated/platform.js";
import {
  bool,
  type Check,
  list,
  map,
  object,
  optional,
  str,
  time,
} from "./answer.js";
import { defined, oneOf, type Words } from "./json.js";

/** A number, or the digits `parseExact` keeps for a long one. */
export const generation: Check<bigint> = (value, at) => {
  if (
    (typeof value === "string" && /^\d+$/.test(value))
    || (typeof value === "number" && Number.isSafeInteger(value))
  ) return BigInt(value);
  throw new BeyondError(
    "protocol",
    `The API's answer is not as expected: ${
      at ?? "a generation"
    } should be a whole number.`,
  );
};

type Group = api.GetEnvGroupResponse;
type Meta = Omit<Group["vars"][string], "generation"> & { generation: bigint };

const meta = object<Meta>({
  allowed_hosts: optional(list(str)),
  from: optional(str),
  generation,
  in_url: optional(bool),
  refs: optional(list(str)),
  revoked: optional(bool),
  secret: bool,
  updated_at: optional(time),
});

const entry: Check<EnvEntry> = (value, at) => {
  const wire = meta(value, at);
  const stored = defined({
    generation: wire.generation,
    updatedAt: wire.updated_at === undefined
      ? undefined
      : new Date(wire.updated_at),
    revoked: wire.revoked ?? false,
    from: wire.from,
    refs: wire.refs ?? [],
  });
  return wire.secret
    ? {
      ...stored,
      secret: true,
      allowedHosts: wire.allowed_hosts ?? [],
      inUrl: wire.in_url ?? false,
    }
    : { ...stored, secret: false };
};

type Warning = NonNullable<
  components["schemas"]["EnvVarsResult"]["warnings"]
>[number];

const wireWarning = object<Warning>({ code: str, key: str, message: str });

/** The spec lists no words for these, so the public type is the list. */
const warningCodes: Words<Exclude<EnvWarning["code"], "unknown">> = {
  in_url_enabled: true,
  allowed_hosts_widened: true,
};

const warning: Check<EnvWarning> = (value, at) => {
  const { code: apiCode, key, message } = wireWarning(value, at);
  const code = oneOf(warningCodes, apiCode);
  return code === "unknown"
    ? { code, apiCode, key, message }
    : { code, key, message };
};

/** A sandbox's variables, or the answer to a change of them. */
export const envList = object<
  { vars: Record<string, EnvEntry>; warnings?: EnvWarning[] }
>({ vars: map(entry), warnings: optional(list(warning)) });

const summary = object<Omit<Group, "vars">>({
  id: str,
  app_id: str,
  name: str,
});

export const groupSummary: Check<EnvGroupSummary> = (value, at) => {
  const { id, app_id, name } = summary(value, at);
  return { id, appId: app_id, name };
};

const groupVars = object<Pick<EnvGroup, "vars">>({ vars: map(entry) });

export const group: Check<EnvGroup> = (value, at) => ({
  ...groupSummary(value, at),
  ...groupVars(value, at),
});
