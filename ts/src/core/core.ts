import type { ApiClient } from "../api.js";
import type { WireVars } from "./env-seal.js";
import type { Http } from "./http.js";
import type { NodeKeys } from "./node-key.js";

/** What every part of one client shares. */
export interface Core {
  readonly api: ApiClient;
  readonly http: Http;
  readonly keys: NodeKeys;
  /** Sealed variables by idempotency key (see `sealOnce`). */
  readonly sealed: Map<string, { digest: string; vars: Promise<WireVars> }>;
}
