// The parts of a client that are not built. Each one says so.
import type { Builds, Repos } from "../builds.js";
import type { StoredLogs } from "../logs.js";
import type { Connections } from "../network.js";
import type { Templates } from "../templates.js";
import { notBuilt } from "./fail.js";

const missing = (what: string) => (): never => notBuilt(what);

export const templates: Templates = Object.freeze({
  build: missing("templates.build()"),
  get: missing("templates.get()"),
  list: missing("templates.list()"),
});

export const builds: Builds = Object.freeze({
  start: missing("builds.start()"),
  get: missing("builds.get()"),
  list: missing("builds.list()"),
});

export const repos: Repos = Object.freeze({
  branches: missing("repos.branches()"),
});

export const connections: Connections = Object.freeze({
  list: missing("connections.list()"),
  get: missing("connections.get()"),
});

export const logs: StoredLogs = Object.freeze({
  search: missing("logs.search()"),
  count: missing("logs.count()"),
});
