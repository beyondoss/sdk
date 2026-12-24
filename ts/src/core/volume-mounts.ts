// What `create` refuses of its volumes before anything is sent: only what the
// API's document states. The API judges the rest.
import { BeyondError } from "../errors.js";
import type { VolumeMount } from "../sandbox.js";
import { record } from "./json.js";
import { checkOptions, type Keys } from "./options.js";

const mountKeys: Keys<VolumeMount> = {
  name: true,
  volumeId: true,
  path: true,
};

const MOST = 8;
const SYSTEM = ["/proc", "/sys", "/dev", "/run"];

/** Whether `path` is `folder` or lies in it. */
const within = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

function refuse(message: string): never {
  throw new BeyondError("bad_input", message);
}

function checkPath(path: unknown, at: string): string {
  if (
    typeof path !== "string" || !path.startsWith("/") || path === "/"
    || SYSTEM.some((folder) => within(path, folder))
  ) {
    refuse(
      `${at}.path must be an absolute path, not / and not under ${
        SYSTEM.join(", ")
      }.`,
    );
  }
  return path;
}

export function checkMounts(volumes: unknown): void {
  if (!Array.isArray(volumes)) refuse("volumes must be a list.");
  if (volumes.length > MOST) refuse(`volumes takes at most ${MOST}.`);
  const paths: string[] = [];
  for (const [index, mount] of volumes.entries()) {
    const at = `volumes[${index}]`;
    checkOptions(at, mount, mountKeys);
    const { name, volumeId, path } = record(mount);
    const given = [name, volumeId].filter((value) => value !== undefined);
    if (given.length !== 1 || typeof given[0] !== "string") {
      refuse(`${at} takes exactly one of name and volumeId, as a string.`);
    }
    const checked = checkPath(path, at);
    if (
      paths.some((other) => within(checked, other) || within(other, checked))
    ) {
      refuse(
        `${at}.path: no two volumes can be at one path or one inside another.`,
      );
    }
    paths.push(checked);
  }
}
