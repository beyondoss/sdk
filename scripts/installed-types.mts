// The types as a user gets them: the packed package, installed in a new project
// outside this repo, compiled under the strictest settings with library
// checking on, together with every example. `ts/dist` has to be built.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ts = join(root, "ts");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function versionOf(name: string): string {
  const manifest: unknown = JSON.parse(
    readFileSync(join(ts, "node_modules", name, "package.json"), "utf8"),
  );
  if (
    typeof manifest !== "object" || manifest === null
    || !("version" in manifest) || typeof manifest.version !== "string"
  ) fail(`${name} has no version.`);
  return manifest.version;
}

/** The strict settings of this repo, and nothing that skips a check. */
const strict = {
  target: "es2023",
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noPropertyAccessFromIndexSignature: true,
  noImplicitOverride: true,
  noImplicitReturns: true,
  noFallthroughCasesInSwitch: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  allowUnreachableCode: false,
  allowUnusedLabels: false,
  noUncheckedSideEffectImports: true,
  verbatimModuleSyntax: true,
  isolatedModules: true,
  erasableSyntaxOnly: true,
  skipLibCheck: false,
  skipDefaultLibCheck: false,
  noEmit: true,
  types: ["node"],
};

/** A server project, and one a bundler builds that also has the DOM's types. */
const projects = {
  node: {
    lib: ["es2023", "esnext.disposable"],
    module: "nodenext",
    moduleResolution: "nodenext",
  },
  bundler: {
    lib: ["es2023", "esnext.disposable", "dom", "dom.asynciterable"],
    module: "preserve",
    moduleResolution: "bundler",
  },
};

const packed = execFileSync("node", [join(root, "scripts/pack.mts")], {
  cwd: root,
  encoding: "utf8",
}).trim().split("\n").at(-1) ?? "";
const dir = mkdtempSync(join(tmpdir(), "beyond-types-"));
let failed = false;
try {
  writeFileSync(
    join(dir, "package.json"),
    `{ "private": true, "type": "module" }\n`,
  );
  writeFileSync(
    join(dir, ".npmrc"),
    "ignore-scripts=true\nmin-release-age=3\nmin-release-age-exclude[]=@beyond.dev/*\n",
  );
  execFileSync("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    join(root, packed),
    `typescript@${versionOf("typescript")}`,
    `@types/node@${versionOf("@types/node")}`,
  ], { cwd: dir, stdio: "inherit" });
  mkdirSync(join(dir, "src"));
  const examples = globSync("examples/*.ts", { cwd: ts });
  if (examples.length === 0) fail("No example to compile.");
  for (const file of examples) {
    copyFileSync(join(ts, file), join(dir, "src", basename(file)));
  }
  for (const [name, options] of Object.entries(projects)) {
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { ...strict, ...options },
        include: ["src"],
      }),
    );
    try {
      execFileSync(join(dir, "node_modules/.bin/tsc"), ["-p", "."], {
        cwd: dir,
        stdio: "inherit",
      });
      console.log(`${name}: ${examples.length} examples compile`);
    } catch {
      console.error(`${name}: does not compile`);
      failed = true;
    }
  }
} finally {
  rmSync(join(root, packed), { force: true });
  rmSync(dir, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
