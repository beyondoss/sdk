import type { ApiClient } from "../api.js";

/** What every part of one client shares. */
export interface Core {
  readonly api: ApiClient;
}
