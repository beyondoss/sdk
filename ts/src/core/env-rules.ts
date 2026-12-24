// What is checked about variables before anything is sealed or sent. No
// message here repeats a value, or anything that could be one by mistake.
import { toASCII } from "tr46";
import { BeyondError, type ErrorDetails } from "../errors.js";
import { failWith } from "./fail.js";
import { record } from "./json.js";

export type PlannedVar =
  | {
    readonly kind: "secret";
    readonly value: string;
    readonly allowedHosts: readonly string[];
    readonly inUrl: boolean;
  }
  | {
    readonly kind: "setting";
    readonly value: string;
    readonly refs: readonly string[];
  }
  | { readonly kind: "from"; readonly from: string };

export type Plan = ReadonlyMap<string, PlannedVar>;

type Reason = ErrorDetails["invalid_env_var"]["reason"];

export function refuse(name: string, reason: Reason, why: string): never {
  throw failWith("invalid_env_var", `${name}: ${why}`, { key: name, reason });
}

function bad(why: string): never {
  throw new BeyondError("bad_input", why);
}

/** A lone surrogate is silently replaced when encoded, changing the value. */
function wellFormed(text: string): boolean {
  return !/\p{Surrogate}/u.test(text);
}

/** Exactly what nodes refuse in a name: a byte below 0x20, or 0x7f. */
function hasControlByte(text: string): boolean {
  return Array.from(text).some((c) => c < " " || c === "\x7f");
}

export function checkName(name: string): void {
  if (
    name === "" || name === "." || name === ".." || name.includes("=")
    || hasControlByte(name) || !wellFormed(name)
  ) bad("A variable's name is empty or has characters a name cannot have.");
}

// ---- allowed_hosts ----

/**
 * Public suffixes people mistake for their own domain. The API holds the full
 * list and is the authority.
 */
const publicSuffixes: ReadonlySet<string> = new Set([
  "com",
  "net",
  "org",
  "io",
  "dev",
  "app",
  "co.uk",
  "github.io",
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "s3.amazonaws.com",
  "cloudfront.net",
  "pages.dev",
  "workers.dev",
]);

/** Lower-case ASCII, IDNs as `xn--`, two labels or more, not an address. */
function canonicalName(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  const labels = host.split(".");
  if (labels.length < 2) return false;
  const label = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
  if (!labels.every((l) => label.test(l) && l.length <= 63)) return false;
  const last = labels.at(-1) ?? "";
  if (/^[0-9]+$/.test(last) || last.startsWith("0x")) return false;
  // An `xn--` label must be a real one, judged the same on every runtime.
  if (!labels.some((l) => l.startsWith("xn--"))) return true;
  return toASCII(host, {
    checkBidi: true,
    checkHyphens: true,
    checkJoiners: true,
    useSTD3ASCIIRules: true,
    verifyDNSLength: true,
  }) === host;
}

/**
 * `host`, `host:port`, `*.suffix` or `*.suffix:port`, already in the one
 * spelling nodes accept. Nothing is rewritten: another spelling would be sealed
 * to something that does not open.
 */
function hostProblem(entry: string): string | undefined {
  const wildcard = entry.startsWith("*.");
  const rest = wildcard ? entry.slice(2) : entry;
  if (!rest || /[^!-~]|[@/\\?#[\]]/.test(rest)) {
    return "must be host, host:port, *.suffix or *.suffix:port";
  }
  let host = rest;
  const colon = rest.lastIndexOf(":");
  if (colon >= 0) {
    const port = rest.slice(colon + 1);
    host = rest.slice(0, colon);
    if (host.includes(":")) return "is an IP address: use a host name";
    if (!/^[0-9]{1,5}$/.test(port) || +port < 1 || +port > 65535) {
      return "has a port that is not a number from 1 to 65535";
    }
  }
  if (!canonicalName(host)) {
    return "must be a full host name in lower case, an IDN in its xn-- form, no trailing dot, not an IP address (such as api.example.com)";
  }
  if (wildcard && publicSuffixes.has(host)) {
    return "would cover every site under a public suffix: name the host you mean";
  }
  return undefined;
}

/** The list as sealed: each entry checked, none repeated, sorted. */
function allowedHosts(name: string, given: unknown): readonly string[] {
  if (given === undefined || (Array.isArray(given) && given.length === 0)) {
    refuse(
      name,
      "no_allowed_hosts",
      "a secret needs allowedHosts, the hosts its value may be sent to. If your program must read the value, pass secret: false.",
    );
  }
  if (!Array.isArray(given)) {
    refuse(name, "invalid_host", "allowedHosts must be a list of host names.");
  }
  if (given.length > 16) {
    refuse(name, "invalid_host", "allowedHosts takes at most 16 entries.");
  }
  const hosts = given.map((entry: unknown, index) => {
    const where = `allowedHosts entry ${index + 1}`;
    if (typeof entry !== "string") {
      refuse(name, "invalid_host", `${where} is not a string.`);
    }
    const problem = hostProblem(entry);
    if (problem !== undefined) {
      refuse(name, "invalid_host", `${where} ${problem}.`);
    }
    return entry;
  }).toSorted();
  if (hosts.some((host, i) => i > 0 && host === hosts[i - 1])) {
    refuse(name, "invalid_host", "allowedHosts repeats an entry.");
  }
  return hosts;
}

// ---- references of a setting ----

const key = /^[A-Za-z_][A-Za-z0-9_]*$/;
const owner = /^[a-z][a-z0-9-]*$/;
/** Unicode White_Space, which is what the server trims. */
const edges = /^\p{White_Space}+|\p{White_Space}+$/gu;

function reference(inner: string): string | undefined {
  const parts = inner.split(".");
  const [scope, a = "", b = ""] = parts;
  if (scope === "self" && parts.length === 2 && key.test(a)) return inner;
  if (
    (scope === "services" || scope === "groups") && parts.length === 3
    && owner.test(a) && key.test(b)
  ) return inner;
  return undefined;
}

/** The references a setting names, sorted and without repeats. */
export function refsOf(name: string, value: string): readonly string[] {
  const refs = new Set<string>();
  // `$${{` is the text `${{` itself; any other `${{` opens a reference.
  for (let i = 0; i < value.length;) {
    if (value.startsWith("$${{", i)) {
      i += 4;
    } else if (value.startsWith("${{", i)) {
      const end = value.indexOf("}}", i + 3);
      const ref = end < 0
        ? undefined
        : reference(value.slice(i + 3, end).replace(edges, ""));
      if (ref === undefined) {
        throw new BeyondError(
          "refs_invalid",
          `${name}: the \${{ at character ${i} is not a closed reference to self.KEY, services.NAME.KEY or groups.NAME.KEY. Write $\${{ for the text itself.`,
        );
      }
      refs.add(ref);
      i = end + 2;
    } else {
      i++;
    }
  }
  return [...refs].toSorted();
}

// ---- a setting must not be a key ----

const prefixes: readonly (readonly [string, string])[] = [
  ["sk_live_", "a Stripe secret key"],
  ["sk_test_", "a Stripe secret key"],
  ["rk_live_", "a Stripe restricted key"],
  ["rk_test_", "a Stripe restricted key"],
  ["whsec_", "a webhook signing secret"],
  ["ghp_", "a GitHub token"],
  ["gho_", "a GitHub token"],
  ["ghs_", "a GitHub token"],
  ["ghu_", "a GitHub token"],
  ["ghr_", "a GitHub token"],
  ["github_pat_", "a GitHub token"],
  ["glpat-", "a GitLab token"],
  ["xoxb-", "a Slack token"],
  ["xoxp-", "a Slack token"],
  ["xapp-", "a Slack token"],
  ["sk-ant-", "an Anthropic key"],
  ["sk-proj-", "an OpenAI key"],
  ["sk-svcacct-", "an OpenAI key"],
  ["AIza", "a Google API key"],
  ["npm_", "an npm token"],
  ["SG.", "a SendGrid key"],
];

/**
 * Which known kind of key a value is, if any. Only recognised formats count: a
 * long random string is as often a commit, a digest or an ID.
 */
export function keyFormat(value: string): string | undefined {
  const v = value.trim();
  for (const [prefix, kind] of prefixes) {
    if (v.startsWith(prefix) && v.length >= prefix.length + 8) return kind;
  }
  if (/^(AKIA|ASIA)[A-Z0-9]{16}$/.test(v)) return "an AWS access key id";
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----/.test(v)) {
    return "a private key";
  }
  if (v.startsWith("eyJ") && v.split(".").length === 3 && v.length > 40) {
    return "a signed token (JWT)";
  }
  const url =
    /^(postgres|postgresql|mysql|mongodb|mongodb\+srv|redis|rediss|amqp|amqps):\/\/[^/]*:[^/]+@/;
  if (url.test(v)) return "a connection string with a password";
  return undefined;
}

// ---- one entry ----

const fields: ReadonlySet<string> = new Set([
  "value",
  "secret",
  "allowedHosts",
  "inUrl",
  "allowKeyShaped",
  "from",
]);

function planVar(name: string, given: unknown): PlannedVar {
  if (typeof given === "string") {
    refuse(
      name,
      "bare_string",
      "write { value, allowedHosts } for a secret, or { value, secret: false } for a setting.",
    );
  }
  if (typeof given !== "object" || given === null || Array.isArray(given)) {
    bad(`${name}: a variable is an object.`);
  }
  const entry = record(given);
  const set = Object.keys(entry).filter((f) => entry[f] !== undefined);
  // The field's name is not repeated: it could be a value written as a key.
  if (!set.every((f) => fields.has(f))) {
    bad(
      `${name}: unknown field. A variable takes value, secret, allowedHosts, inUrl, allowKeyShaped or from.`,
    );
  }
  const { value, secret, inUrl, allowKeyShaped, from } = entry;
  if (from !== undefined) {
    if (set.length > 1) {
      refuse(
        name,
        "from_with_fields",
        "from takes a group's variable whole, with no other field.",
      );
    }
    if (
      typeof from !== "string" || !from.startsWith("groups.")
      || reference(from) === undefined
    ) bad(`${name}: from must be groups.NAME.KEY.`);
    return { kind: "from", from };
  }
  if (typeof value !== "string") bad(`${name}: value must be a string.`);
  if (!wellFormed(value)) {
    bad(
      `${name}: value has an unpaired surrogate, so it cannot be kept exact.`,
    );
  }
  for (const flag of [secret, inUrl, allowKeyShaped]) {
    if (flag !== undefined && typeof flag !== "boolean") {
      bad(`${name}: secret, inUrl and allowKeyShaped are true or false.`);
    }
  }
  if (secret === false) {
    if (entry["allowedHosts"] !== undefined) {
      refuse(
        name,
        "hosts_on_setting",
        "the program holds a setting's value, so allowedHosts has no meaning. Remove secret: false to keep it a secret.",
      );
    }
    if (inUrl !== undefined) {
      refuse(name, "in_url_on_setting", "inUrl is only for a secret.");
    }
    const kind = keyFormat(value);
    if (kind !== undefined && allowKeyShaped !== true) {
      refuse(
        name,
        "key_shaped_setting",
        `the value looks like ${kind}, and a setting can be read by the program. Give it allowedHosts to keep it a secret, or pass allowKeyShaped: true.`,
      );
    }
    return { kind: "setting", value, refs: refsOf(name, value) };
  }
  if (allowKeyShaped !== undefined) {
    bad(`${name}: allowKeyShaped is only for a setting.`);
  }
  return {
    kind: "secret",
    value,
    allowedHosts: allowedHosts(name, entry["allowedHosts"]),
    inUrl: inUrl === true,
  };
}

/** Every entry checked. Throws before anything is sealed or sent. */
export function planVars(vars: unknown): Plan {
  if (typeof vars !== "object" || vars === null || Array.isArray(vars)) {
    bad("envVars is an object of name to variable.");
  }
  return new Map(
    Object.entries(vars).map(([name, given]: [string, unknown]) => {
      checkName(name);
      return [name, planVar(name, given)];
    }),
  );
}
