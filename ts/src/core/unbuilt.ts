// The parts of the approved shape that are not built. Each one says so.
import type { SandboxEnv } from "../env.js";
import type { Files } from "../files.js";
import type { Jobs } from "../jobs.js";
import type { SandboxConnections } from "../network.js";
import { notBuilt } from "./fail.js";

const missing = (what: string) => (): never => notBuilt(what);

export const env: SandboxEnv = {
  list: missing("sandbox.env.list()"),
  set: missing("sandbox.env.set()"),
  setAll: missing("sandbox.env.setAll()"),
  delete: missing("sandbox.env.delete()"),
};

export const connections: SandboxConnections = {
  list: missing("sandbox.connections.list()"),
  link: missing("sandbox.connections.link()"),
  unlink: missing("sandbox.connections.unlink()"),
};

export const jobs: Jobs = {
  get transport(): never {
    return notBuilt("sandbox.jobs");
  },
  get name(): never {
    return notBuilt("sandbox.jobs");
  },
  start: missing("sandbox.jobs.start()"),
  get: missing("sandbox.jobs.get()"),
  list: missing("sandbox.jobs.list()"),
  resume: missing("sandbox.jobs.resume()"),
  wipe: missing("sandbox.jobs.wipe()"),
  removeEnded: missing("sandbox.jobs.removeEnded()"),
  scope: missing("sandbox.jobs.scope()"),
};

export const files: Files = {
  read: missing("sandbox.files.read()"),
  readBytes: missing("sandbox.files.readBytes()"),
  readStream: missing("sandbox.files.readStream()"),
  write: missing("sandbox.files.write()"),
  stat: missing("sandbox.files.stat()"),
  list: missing("sandbox.files.list()"),
  search: missing("sandbox.files.search()"),
  delete: missing("sandbox.files.delete()"),
};
