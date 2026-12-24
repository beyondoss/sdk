// The npm rules for every package in the repo. It runs before and without an
// install, so it uses only Node.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const published = "@beyond.dev/sdk";
const minimumAgeDays = 3;
// Our own packages are not held back by the age rule.
const ownScope = "@beyond.dev/";
const registry = "https://registry.npmjs.org/";
const npmrc = [
  "ignore-scripts=true",
  "allow-git=none",
  "allow-remote=none",
  "allow-file=none",
  "allow-directory=none",
  "save-exact=true",
  `min-release-age=${minimumAgeDays}`,
  `min-release-age-exclude[]=${ownScope}*`,
  "",
].join("\n");
// A version, or an alias of one: `npm:<name>@<version>`.
const exact = /^(?:npm:(?:@[\w.-]+\/)?[\w.-]+@)?\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const installScripts = ["preinstall", "install", "postinstall", "prepare"];

const failures: string[] = [];
const locked = new Map<string, Set<string>>();

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function readJson(path: string): Record<string, unknown> {
  return object(JSON.parse(readFileSync(path, "utf8")));
}

function checkPackage(file: string): void {
  const dir = dirname(file);
  const manifest = readJson(file);
  const lock = readJson(join(dir, "package-lock.json"));
  const packages = object(lock["packages"]);
  const root = object(packages[""]);

  if (readFileSync(join(dir, ".npmrc"), "utf8") !== npmrc) {
    failures.push(`${dir}/.npmrc differs from the required settings`);
  }
  if (manifest["name"] !== published && manifest["private"] !== true) {
    failures.push(`${file}: only ${published} may be published`);
  }
  if (lock["lockfileVersion"] !== 3) {
    failures.push(`${dir}: lockfileVersion must be 3`);
  }
  for (const script of installScripts) {
    if (script in object(manifest["scripts"])) {
      failures.push(`${file}: install script "${script}" is not allowed`);
    }
  }
  for (
    const group of [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
    ]
  ) {
    const wanted = object(manifest[group]);
    const got = object(root[group]);
    const names = new Set([...Object.keys(wanted), ...Object.keys(got)]);
    for (const name of names) {
      if (wanted[name] !== got[name]) {
        failures.push(`${dir}: the lockfile is stale for ${name}`);
      }
    }
    for (const [name, version] of Object.entries(wanted)) {
      if (typeof version !== "string" || !exact.test(version)) {
        failures.push(
          `${file}: ${name} must be an exact registry version, not ${
            JSON.stringify(version)
          }`,
        );
      }
    }
  }
  for (const [path, value] of Object.entries(packages)) {
    if (path !== "") {
      checkEntry(dir, manifest, path, packages, object(value));
    }
  }
}

function checkEntry(
  dir: string,
  manifest: Record<string, unknown>,
  path: string,
  packages: Record<string, unknown>,
  entry: Record<string, unknown>,
): void {
  const where = `${dir}/package-lock.json: ${path}`;
  if (entry["hasInstallScript"] === true) {
    failures.push(`${where} has an install script`);
  }
  const resolved = entry["resolved"];
  const integrity = entry["integrity"];
  // A bundled module is covered by the hash of the archive it arrives in.
  if (entry["inBundle"] === true && !resolved && !integrity) {
    const parent = object(
      packages[path.slice(0, path.lastIndexOf("/node_modules/"))],
    );
    if (!parent["integrity"] && parent["inBundle"] !== true) {
      failures.push(`${where} is bundled in a package without a hash`);
    }
    return;
  }
  if (
    typeof integrity !== "string"
    || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)
  ) {
    failures.push(`${where} has no sha512 integrity hash`);
  }
  // npm installs whatever `resolved` names into the folder the path names, so
  // the two must agree.
  const folder = path.slice(path.lastIndexOf("node_modules/") + 13);
  const name = typeof entry["name"] === "string" ? entry["name"] : folder;
  const version = entry["version"];
  if (
    typeof version !== "string"
    || resolved
      !== `${registry}${name}/-/${name.split("/").at(-1)}-${version}.tgz`
  ) {
    failures.push(
      `${where} is not a registry release of ${name}: ${
        JSON.stringify(resolved)
      }`,
    );
    return;
  }
  if (name !== folder && !asksFor(manifest, path, `npm:${name}@${version}`)) {
    failures.push(
      `${where} is ${name}, an alias package.json does not ask for`,
    );
  }
  locked.set(name, (locked.get(name) ?? new Set()).add(version));
}

/** Whether the manifest itself asks for `spec` at this place. */
function asksFor(
  manifest: Record<string, unknown>,
  path: string,
  spec: string,
): boolean {
  return ["dependencies", "devDependencies", "optionalDependencies"].some(
    (group) =>
      Object.entries(object(manifest[group])).some(
        ([asked, wanted]) =>
          path === `node_modules/${asked}` && wanted === spec,
      ),
  );
}

async function checkAge(name: string, versions: Set<string>): Promise<void> {
  if (name.startsWith(ownScope)) return;
  const response = await fetch(`${registry}${name}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    failures.push(`${name}: the registry answered ${response.status}`);
    return;
  }
  const times = object(object(await response.json())["time"]);
  for (const version of versions) {
    const time = times[version];
    const age = typeof time === "string"
      ? (Date.now() - Date.parse(time)) / 86_400_000
      : Number.NaN;
    if (!(age >= minimumAgeDays)) {
      failures.push(
        `${name}@${version} was published ${
          Number.isNaN(age)
            ? "at an unknown time"
            : `${age.toFixed(1)} days ago`
        }; the minimum is ${minimumAgeDays}`,
      );
    }
  }
}

const manifests = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((file) => /(^|\/)package\.json$/.test(file));

for (const file of manifests) checkPackage(file);
await Promise.all(
  Array.from(locked, ([name, versions]) => checkAge(name, versions)),
);

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`${manifests.length} packages, ${locked.size} locked names: ok`);
