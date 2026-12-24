// The code shown in docs: every `@example` of the public types and every `ts`
// block of the guide, each as a module of its own, given what it names from the
// package and, declared once below, what it takes from the code around it.
import { globSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const ts = resolve(import.meta.dirname, "..", "ts");

/** What an example may use without declaring it, and its type. */
const AROUND: Readonly<Record<string, string>> = {
  apiKey: "string",
  app_id: "string",
  appId: "string",
  branchId: "string",
  build: "sdk.Build",
  change: "sdk.EnvChange",
  connectionId: "string",
  counts: "sdk.LogCounts",
  entry: "sdk.EnvEntry",
  error: "unknown",
  event: "sdk.EnvEvent",
  groupId: "string",
  id: "string",
  job: "sdk.PipedJob",
  key: "string",
  listing: "sdk.FileListing",
  metric: "sdk.Metric",
  newKey: "string",
  options: "sdk.LogCountOptions & sdk.MetricsOptions",
  publicKey: "string",
  repoId: "string",
  result: "sdk.ExecResult & sdk.SearchFilesResult",
  row: "sdk.StoredLogRow",
  sandbox: "sdk.OwnedSandbox",
  sandboxId: "string",
  save: "(value: unknown) => Promise<void>",
  server: "sdk.PipedJob",
  snapshot: "sdk.ReadySnapshot",
  start: "Date",
  end: "Date",
  stripeKey: "string",
  templateId: "string",
  tenantId: "string",
  url: "string",
  userPath: "string",
  volume: "sdk.Volume",
  yesterday: "Date",
};

export interface Example {
  /** Where it is written. */
  readonly at: string;
  readonly code: string;
}

function read(file: string): string {
  return readFileSync(join(ts, file), "utf8");
}

/** Each entry point of the package and the files whose names it gives. */
function exported(): Map<string, string> {
  const names = new Map<string, string>();
  for (const file of globSync("src/*.ts", { cwd: ts })) {
    const text = read(file);
    const from = file.endsWith("tools.ts")
      ? "@beyond.dev/sdk/tools"
      : "@beyond.dev/sdk";
    for (
      const found of text.matchAll(
        /^export (?:declare )?(?:const|function|class|interface|type) (\w+)/gm,
      )
    ) names.set(found[1] ?? "", from);
    if (from === "@beyond.dev/sdk/tools") names.set("agentTools", from);
  }
  return names;
}

function fromTsdoc(): Example[] {
  return globSync("src/*.ts", { cwd: ts }).toSorted().flatMap((file) => {
    const text = read(file);
    return Array.from(text.matchAll(/\/\*\*[\s\S]*?\*\//g)).flatMap(
      (comment) => {
        const line = text.slice(0, comment.index).split("\n").length;
        const lines = comment[0].slice(3, -2).split("\n")
          .map((each) => each.replace(/^\s*\* ?/, ""));
        return lines.join("\n").split("@example").slice(1).map((part) => ({
          at: `ts/${file}:${line}`,
          code: (part.split(/\n@\w/)[0] ?? "").trim(),
        }));
      },
    );
  });
}

function fromMarkdown(file: string): Example[] {
  const text = read(file);
  return Array.from(text.matchAll(/^```ts\n([\s\S]*?)^```$/gm), (found) => ({
    at: `ts/${file}:${text.slice(0, found.index).split("\n").length}`,
    code: (found[1] ?? "").trim(),
  }));
}

/** The names a module of its own declares or imports, not to be imported. */
function declaredBy(code: string): Set<string> {
  const imported = Array.from(
    code.matchAll(/\bimport (?:type )?\{([^}]*)\}/g),
    (found) => (found[1] ?? "").match(/\w+/g) ?? [],
  ).flat();
  return new Set([
    ...imported,
    ...Array.from(
      code.matchAll(/\b(?:const|let|type|interface|function) (\w+)/g),
      (found) => found[1] ?? "",
    ),
  ]);
}

/**
 * Writes each example as `<folder>/<index>.ts`, in a new folder under `ts/`
 * that the caller removes.
 */
export function writeExamples(): {
  readonly folder: string;
  readonly examples: readonly Example[];
} {
  const examples = [...fromTsdoc(), ...fromMarkdown("GUIDE.md")];
  if (examples.length === 0) throw new Error("No example found to check.");
  const names = exported();
  const folder = mkdtempSync(join(ts, "tsdoc-"));
  const declarations = Object.entries(AROUND)
    .map(([name, type]) => `  const ${name}: ${type};`);
  writeFileSync(
    join(folder, "around.ts"),
    `import type * as sdk from "@beyond.dev/sdk";\ndeclare global {\n${
      declarations.join("\n")
    }\n}\nexport {};\n`,
  );
  for (const [index, { code }] of examples.entries()) {
    // Strings and comments name nothing.
    const bare = code.replaceAll(/"[^"\n]*"|\/\/.*/g, "");
    const own = declaredBy(bare);
    const wanted = [...names].filter(([name]) =>
      !own.has(name) && new RegExp(`(?<![.\\w])${name}\\b`).test(bare)
    );
    const imports = [...new Set(wanted.map(([, from]) => from))]
      .map((from) => {
        const each = wanted.filter(([, its]) => its === from);
        return `import { ${
          each.map(([name]) => name).join(", ")
        } } from "${from}";\n`;
      })
      .join("");
    writeFileSync(
      join(folder, `${index}.ts`),
      `${imports}${code}\nexport {};\n`,
    );
  }
  return { folder, examples };
}
