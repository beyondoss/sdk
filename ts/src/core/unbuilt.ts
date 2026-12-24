// The parts of the approved shape that are not built. Each one says so.
import type { Files } from "../files.js";
import type { SandboxConnections } from "../network.js";
import { notBuilt } from "./fail.js";

const missing = (what: string) => (): never => notBuilt(what);

export const connections: SandboxConnections = {
  list: missing("sandbox.connections.list()"),
  link: missing("sandbox.connections.link()"),
  unlink: missing("sandbox.connections.unlink()"),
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
