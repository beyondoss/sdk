// Fails unless every `@example` of the public types compiles. Each is a module
// of its own, given what it names from the package and, declared once below,
// what it takes from the code around it.
import { spawnSync } from "node:child_process";
import {
  globSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";

const ts = resolve(import.meta.dirname, "..", "ts");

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

const sources = globSync("src/*.ts", { cwd: ts }).map((file) => ({
  file,
  text: readFileSync(join(ts, file), "utf8"),
}));

const exported = new Set(
  sources.flatMap(({ text }) =>
    Array.from(
      text.matchAll(
        /^export (?:declare )?(?:const|function|class|interface|type) (\w+)/gm,
      ),
      (found) => found[1] ?? "",
    )
  ),
);

interface Example {
  readonly at: string;
  readonly code: string;
}

const examples: Example[] = sources.flatMap(({ file, text }) =>
  Array.from(text.matchAll(/\/\*\*[\s\S]*?\*\//g)).flatMap((comment) => {
    const line = text.slice(0, comment.index).split("\n").length;
    const lines = comment[0].slice(3, -2).split("\n")
      .map((each) => each.replace(/^\s*\* ?/, ""));
    return lines.join("\n").split("@example").slice(1).map((part) => ({
      at: `ts/${file}:${line}`,
      code: (part.split(/\n@\w/)[0] ?? "").trim(),
    }));
  })
);
if (examples.length === 0) {
  console.error("No @example found to check.");
  process.exit(1);
}

/** The names a module of its own declares, which must not be imported. */
function declaredBy(code: string): Set<string> {
  return new Set(
    Array.from(
      code.matchAll(/\b(?:const|let|type|interface|function) (\w+)/g),
      (found) => found[1] ?? "",
    ),
  );
}

const folder = mkdtempSync(join(ts, "tsdoc-"));
let problems = "";
try {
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
    const wanted = [...exported].filter((name) =>
      !own.has(name) && new RegExp(`(?<![.\\w])${name}\\b`).test(bare)
    );
    const imports = wanted.length === 0
      ? ""
      : `import { ${
        wanted.map((name) => name).join(", ")
      } } from "@beyond.dev/sdk";\n`;
    writeFileSync(
      join(folder, `${index}.ts`),
      `${imports}${code}\nexport {};\n`,
    );
  }
  writeFileSync(
    join(folder, "tsconfig.json"),
    JSON.stringify({
      extends: "../tsconfig.json",
      // An example shows a value and stops there, and may import a type.
      compilerOptions: {
        noUnusedLocals: false,
        verbatimModuleSyntax: false,
        isolatedModules: false,
        paths: { "@beyond.dev/sdk": ["../src/index.ts"] },
      },
      include: [".", "../src/**/*.d.ts"],
    }),
  );
  const run = spawnSync(
    join(ts, "node_modules", ".bin", "tsc"),
    ["-p", basename(folder), "--pretty", "false"],
    { cwd: ts, encoding: "utf8" },
  );
  if (run.error) throw run.error;
  if (run.status !== 0) {
    problems = run.stdout.replaceAll(
      /^[^\s(]*?(\d+)\.ts\((\d+),\d+\)/gm,
      (_, index: string, line: string) =>
        `${examples[Number(index)]?.at} (line ${line} of the module)`,
    );
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

if (problems !== "") {
  console.error(problems);
  process.exit(1);
}
console.log(`${examples.length} @example blocks compile`);
