// Writes ts/llms.txt from the public types and the examples that compile. Fails
// when a public method has no example that calls it. With --check, writes
// nothing and fails if the committed file differs.
import { globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import compiler from "typescript";
import { type Example, ts, writeExamples } from "../../../scripts/examples.mts";

const entries = [
  ["@beyond.dev/sdk", "src/index.ts"],
  ["@beyond.dev/sdk/tools", "src/tools.ts"],
] as const;

// Most of a job's methods are the engine's, so they are read from its type, not
// from the members written here.
const jobs = new Set(["PipedJob", "PtyJob"]);

interface Method {
  /** `Files.read`, or `agentTools` for a function. */
  readonly name: string;
  readonly from: string;
  readonly declarations: compiler.SignatureDeclaration[];
}

const { folder, examples } = writeExamples();
try {
  const shown = globSync("examples/*.ts", { cwd: ts }).toSorted();
  const host = compiler.createCompilerHost({});
  host.getCurrentDirectory = () => ts;
  const program = compiler.createProgram({
    host,
    rootNames: [
      ...entries.map(([, file]) => join(ts, file)),
      ...globSync("src/**/*.d.ts", { cwd: ts }).map((file) => join(ts, file)),
      ...shown.map((file) => join(ts, file)),
      join(folder, "around.ts"),
      ...examples.map((_, index) => join(folder, `${index}.ts`)),
    ],
    options: {
      target: compiler.ScriptTarget.ES2023,
      lib: ["lib.es2023.d.ts", "lib.esnext.disposable.d.ts"],
      module: compiler.ModuleKind.NodeNext,
      moduleResolution: compiler.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      types: ["node"],
      paths: Object.fromEntries(
        entries.map(([name, file]) => [name, [join(ts, file)]]),
      ),
    },
  });
  const checker = program.getTypeChecker();
  const methods = publicMethods(program, checker);
  const callers = calls(program, checker, methods, [
    ...examples.map((each, index) => ({
      file: join(folder, `${index}.ts`),
      example: each,
    })),
    ...shown.map((file) => ({
      file: join(ts, file),
      example: {
        at: `ts/${file}`,
        code: readFileSync(join(ts, file), "utf8").trim(),
      },
    })),
  ]);

  const missing = methods.filter((method) => !callers.has(method.name));
  if (missing.length > 0) {
    console.error(
      `No example calls these public methods. Add an @example that does:\n${
        missing.map((method) => `  ${method.name}`).join("\n")
      }`,
    );
    process.exitCode = 1;
  } else {
    write(render(methods, callers), methods.length);
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

function write(text: string, count: number): void {
  const file = join(ts, "llms.txt");
  if (!process.argv.includes("--check")) {
    writeFileSync(file, text);
    console.log(`ts/llms.txt: ${count} methods`);
    return;
  }
  if (readFileSync(file, "utf8") !== text) {
    console.error("ts/llms.txt is stale: run `mise run generate:docs`.");
    process.exitCode = 1;
    return;
  }
  console.log(`ts/llms.txt is current: ${count} methods, each with an example`);
}

/** Every method and function an entry point gives, declared in this package. */
function publicMethods(
  program: compiler.Program,
  checker: compiler.TypeChecker,
): Method[] {
  const found = new Map<string, Method>();
  const add = (
    name: string,
    from: string,
    declaration: compiler.SignatureDeclaration,
  ) => {
    const method = found.get(name) ?? { name, from, declarations: [] };
    if (!method.declarations.includes(declaration)) {
      method.declarations.push(declaration);
    }
    found.set(name, method);
  };
  for (const [from, file] of entries) {
    const source = program.getSourceFile(join(ts, file));
    const module = source && checker.getSymbolAtLocation(source);
    if (module === undefined) throw new Error(`${file} is not a module`);
    for (let symbol of checker.getExportsOfModule(module)) {
      if (symbol.flags & compiler.SymbolFlags.Alias) {
        symbol = checker.getAliasedSymbol(symbol);
      }
      for (const declaration of symbol.declarations ?? []) {
        const inPackage = declaration.getSourceFile().fileName
          .startsWith(join(ts, "src"));
        if (!inPackage) continue;
        if (jobs.has(symbol.name)) {
          const job = checker.getDeclaredTypeOfSymbol(symbol);
          for (const property of checker.getPropertiesOfType(job)) {
            const type = checker.getTypeOfSymbol(property);
            for (const { declaration: one } of type.getCallSignatures()) {
              if (one !== undefined && !compiler.isJSDocSignature(one)) {
                add(`Job.${property.name}`, from, one);
              }
            }
          }
        } else if (compiler.isFunctionDeclaration(declaration)) {
          add(symbol.name, from, declaration);
        } else if (
          compiler.isInterfaceDeclaration(declaration)
          || compiler.isClassDeclaration(declaration)
        ) {
          for (const member of declaration.members) {
            if (
              (compiler.isMethodSignature(member)
                || compiler.isMethodDeclaration(member))
              && compiler.isIdentifier(member.name)
              && !(compiler.getCombinedModifierFlags(member)
                & (compiler.ModifierFlags.Private
                  | compiler.ModifierFlags.Protected))
            ) add(`${symbol.name}.${member.name.text}`, from, member);
          }
        }
      }
    }
  }
  return [...found.values()]
    .toSorted((a, b) => a.name < b.name ? -1 : 1);
}

/** For each method, the examples that call it, as the compiler resolves them. */
function calls(
  program: compiler.Program,
  checker: compiler.TypeChecker,
  methods: readonly Method[],
  modules: readonly { file: string; example: Example }[],
): Map<string, Example[]> {
  const names = new Map<compiler.Node, string>(
    methods.flatMap((method) =>
      method.declarations.map((each) => [each, method.name] as const)
    ),
  );
  const callers = new Map<string, Example[]>();
  for (const { file, example } of modules) {
    const source = program.getSourceFile(file);
    if (source === undefined) throw new Error(`${file} was not read`);
    const visit = (node: compiler.Node): void => {
      if (compiler.isCallExpression(node)) {
        const declaration = checker.getResolvedSignature(node)?.declaration;
        const name = declaration && names.get(declaration);
        if (name !== undefined) {
          const list = callers.get(name) ?? [];
          if (!list.includes(example)) list.push(example);
          callers.set(name, list);
        }
      }
      compiler.forEachChild(node, visit);
    };
    visit(source);
  }
  return callers;
}

/** The method's own example when it has one that calls it, else the shortest. */
function best(method: Method, callers: readonly Example[]): Example {
  const own = method.declarations.flatMap((declaration) =>
    compiler.getJSDocTags(declaration)
      .filter((tag) => tag.tagName.text === "example")
      .map((tag) => compiler.getTextOfJSDocComment(tag.comment)?.trim())
  );
  const found = callers.find((each) => own.includes(each.code))
    ?? callers.toSorted((a, b) => a.code.length - b.code.length)[0];
  if (found === undefined) throw new Error(`${method.name} has no example`);
  return found;
}

function summary(method: Method): string {
  for (const declaration of method.declarations) {
    const text = compiler.getJSDocCommentsAndTags(declaration)
      .filter(compiler.isJSDoc)
      .map((doc) => compiler.getTextOfJSDocComment(doc.comment) ?? "")
      .join(" ");
    const first = text.replaceAll(/\s+/g, " ").trim().split(/(?<=\.) /)[0];
    if (first) return first;
  }
  return "";
}

function signature(declaration: compiler.SignatureDeclaration): string {
  const source = declaration.getSourceFile();
  const text = declaration.getText(source);
  const body = compiler.isFunctionDeclaration(declaration)
      || compiler.isMethodDeclaration(declaration)
    ? declaration.body
    : undefined;
  const head = body === undefined
    ? text
    : text.slice(0, body.getStart(source) - declaration.getStart(source));
  return head.replaceAll(/\/\*\*[\s\S]*?\*\/\s*/g, "")
    .replaceAll(/\s+/g, " ").replace(/^export (declare )?/, "").trim();
}

function render(
  methods: readonly Method[],
  callers: ReadonlyMap<string, readonly Example[]>,
): string {
  const owner = (method: Method) => method.name.split(".")[0] ?? method.name;
  const sections = [...new Set(methods.map(owner))].map((named) =>
    [
      named,
      methods.filter((method) => owner(method) === named),
    ] as const
  ).map(([named, each]) =>
    [
      `## ${named}`,
      ...each.map((method) => {
        const signatures = method.declarations
          // An implementation's signature is not one a caller can use.
          .filter((one, _, all) =>
            all.length === 1
            || !(compiler.isFunctionDeclaration(one) && one.body !== undefined)
          )
          .map(signature);
        return [
          `### ${method.name}`,
          summary(method),
          "```ts",
          ...signatures,
          "```",
          "Example:",
          "```ts",
          best(method, callers.get(method.name) ?? []).code,
          "```",
        ].filter(Boolean).join("\n\n");
      }),
    ].join("\n\n")
  );
  return `# @beyond.dev/sdk

> Start a Linux sandbox from TypeScript: run code in it, fork it, save it, and give a model tools that work in it. Server-side Node 22.14 or later.

Generated from the package's types and examples. Do not edit.

- Read GUIDE.md first: the handful of calls most programs need, and the rules that catch people out.
- SECURITY-LIMITS.md: what a secret is protected from, and what it is not.
- dist/index.d.mts and dist/tools.d.mts: every type, with its documentation.
- Entry points: \`@beyond.dev/sdk\`, and \`@beyond.dev/sdk/tools\` for tools a model can call.
- Any API operation without a method of its own: \`await beyond.api.GET("/v1/apps")\`, typed, with POST, PUT, PATCH and DELETE too.
- Every failure is a \`BeyondError\` with \`code\`, \`hint\` and \`retryable\`. A command that exits non-zero is a result, not an error.

# Every method

${sections.join("\n\n")}
`;
}
