// Writes ts/src/generated from specs/. With --check, writes nothing and fails
// if the committed files differ.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import openapiTS, { astToString } from "openapi-typescript";

type Json = Record<string, unknown>;

const root = resolve(import.meta.dirname, "../../..");
const out = join(root, "ts/src/generated");
const methods = ["get", "put", "post", "patch", "delete"];

function object(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function read(path: string): Json {
  return object(JSON.parse(readFileSync(join(root, path), "utf8")));
}

const withoutNumber = (name: string): string => name.replace(/\d+$/, "");

/**
 * The platform spec numbers component names that collide, in the order the
 * server happens to build them (`CreateRequestBody3`), so which schema owns a
 * name can change when an unrelated endpoint is added. Those, and the request
 * and response wrappers, are written out where they are used instead.
 */
function unstable(all: readonly string[]): Set<string> {
  const numbered = new Set(
    all.filter((name) => withoutNumber(name) !== name).map(withoutNumber),
  );
  return new Set(
    all.filter((name) =>
      numbered.has(withoutNumber(name))
      || /(?:Request|Response)Body$/.test(name)
    ),
  );
}

function inline(
  value: unknown,
  schemas: Json,
  gone: ReadonlySet<string>,
  open: string[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => inline(item, schemas, gone, open));
  }
  if (typeof value !== "object" || value === null) return value;
  const node = object(value);
  const ref = node["$ref"];
  if (typeof ref === "string" && ref.startsWith("#/components/schemas/")) {
    const name = ref.slice("#/components/schemas/".length);
    if (!gone.has(name)) return node;
    if (open.includes(name) || !(name in schemas)) {
      throw new Error(`cannot inline ${ref}: missing or recursive`);
    }
    return inline(schemas[name], schemas, gone, [...open, name]);
  }
  return Object.fromEntries(
    Object.entries(node).map((
      [k, v],
    ) => [k, inline(v, schemas, gone, open)]),
  );
}

async function types(spec: string, document: Json): Promise<string> {
  // The parser mutates what it is given and takes only a JSON string or object.
  const ast = await openapiTS(JSON.stringify(document), {
    // A field with a default may be left out: the API fills it in.
    defaultNonNullable: false,
  });
  return `// Generated from ${spec} by \`mise run generate:types\`. Do not edit.\n\n${
    astToString(ast)
  }`;
}

/** Stable public names for the operations the coverage file says we handle. */
function names(platform: Json): string {
  const coverage = object(read("specs/coverage.json")["platform"]);
  const paths = object(platform["paths"]);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const [operation, entry] of Object.entries(coverage)) {
    const name = object(entry)["name"];
    if (typeof name !== "string") continue;
    if (seen.has(name)) throw new Error(`public name ${name} is used twice`);
    seen.add(name);
    const [verb = "", path = ""] = operation.split(" ");
    const method = verb.toLowerCase();
    const item = object(paths[path]);
    const found = object(item[method]);
    // A removed operation is reported by the coverage check.
    if (!methods.includes(method) || Object.keys(found).length === 0) continue;
    const at = `paths[${JSON.stringify(path)}][${JSON.stringify(method)}]`;
    const parameters = [item, found].flatMap((from) => {
      const list: unknown = from["parameters"];
      return Array.isArray(list) ? list.map(object) : [];
    });
    if (parameters.some((p) => p["in"] === "query")) {
      lines.push(
        `export type ${name}Query = NonNullable<${at}["parameters"]["query"]>;`,
      );
    }
    if (found["requestBody"] !== undefined) {
      lines.push(
        `export type ${name}Request = Json<NonNullable<${at}["requestBody"]>>;`,
      );
    }
    const success = Object.entries(object(found["responses"]))
      .filter(([status, response]) =>
        status.startsWith("2") && object(response)["content"] !== undefined
      )
      .map(([status]) => status);
    if (success.length > 0) {
      lines.push(
        `export type ${name}Response = Json<${at}["responses"][${
          success.join(" | ")
        }]>;`,
      );
    }
  }
  return [
    "// Generated from specs/platform.json and specs/coverage.json by",
    "// `mise run generate:types`. Do not edit.",
    "",
    "import type { paths } from \"./platform.js\";",
    "",
    "type Json<T> = T extends { content: { \"application/json\": infer Body } }",
    "  ? Body",
    "  : never;",
    "",
    ...lines,
    "",
  ].join("\n");
}

/** Every error code the guest spec says a sandbox answers. */
function errorCodes(guest: Json): string {
  const codes = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === "x-error-codes" && Array.isArray(inner)) {
        for (const code of inner) codes.add(String(code));
      } else walk(inner);
    }
  };
  walk(guest);
  if (codes.size === 0) throw new Error("specs/guest.json lists no error code");
  return [
    "// Generated from specs/guest.json by `mise run generate:types`. Do not edit.",
    "",
    "export type GuestErrorCode =",
    ...[...codes].toSorted().map((code) => `  | ${JSON.stringify(code)}`),
    ";",
    "",
  ].join("\n");
}

function format(file: string, text: string): string {
  return execFileSync("dprint", ["fmt", "--stdin", join(out, file)], {
    cwd: root,
    input: text,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

const platform = read("specs/platform.json");
const components = object(platform["components"]);
const schemas = object(components["schemas"]);
const gone = unstable(Object.keys(schemas));
const kept = Object.fromEntries(
  Object.entries(schemas)
    .filter(([name]) => !gone.has(name))
    .map(([name, schema]) => [name, inline(schema, schemas, gone, [])]),
);
const stable = {
  ...object(inline(platform, schemas, gone, [])),
  components: { ...components, schemas: kept },
};

const files = new Map([
  ["platform.ts", await types("specs/platform.json", stable)],
  ["guest.ts", await types("specs/guest.json", read("specs/guest.json"))],
  ["names.ts", names(platform)],
  ["guest-errors.ts", errorCodes(read("specs/guest.json"))],
]);

const check = process.argv.includes("--check");
mkdirSync(out, { recursive: true });
const stale: string[] = [];
for (const [file, text] of files) {
  const formatted = format(file, text);
  const path = join(out, file);
  if (!check) writeFileSync(path, formatted);
  else if (!readdirSync(out).includes(file)) stale.push(`${file} is missing`);
  else if (readFileSync(path, "utf8") !== formatted) {
    stale.push(`${file} is out of date or was edited by hand`);
  }
}
for (const file of readdirSync(out)) {
  if (!files.has(file)) stale.push(`${file} is not generated`);
}
if (stale.length > 0) {
  console.error(
    `ts/src/generated: ${stale.join("; ")}. Run \`mise run generate:types\`.`,
  );
  process.exit(1);
}
