// The parts of the approved shape that are not built. Each one says so.
import type { SandboxConnections } from "../network.js";
import { notBuilt } from "./fail.js";

const missing = (what: string) => (): never => notBuilt(what);

export const connections: SandboxConnections = {
  list: missing("sandbox.connections.list()"),
  link: missing("sandbox.connections.link()"),
  unlink: missing("sandbox.connections.unlink()"),
};
