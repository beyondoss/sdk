import type { CallOptions } from "./common.js";

/**
 * A number of yours that a `plan_limit` refusal counts. The API may count more:
 * any name it sends comes through as it is.
 *
 * @example
 * const name: CountedLimit = "active_sandboxes";
 */
export type CountedLimit =
  | "active_sandboxes"
  | "active_apps"
  | "volumes"
  | "volume_gib"
  | (string & {});

/**
 * What a support request is about, beside its message.
 *
 * @example
 * const about: SupportRequestOptions = { limit: "volumes", requested: 40 };
 */
export interface SupportRequestOptions extends CallOptions {
  /**
   * The limit you want raised. Pass a refusal's `limit` as it is. Leave it out
   * if this is not about a limit. The API refuses a name it cannot raise.
   */
  limit?: CountedLimit | undefined;
  /** How many you want of `limit`. Only with `limit`. */
  requested?: number | undefined;
}

/**
 * A support request the API has taken.
 *
 * @example
 * const { email } = await beyond.supportRequests.create("We launch next week.");
 */
export interface SupportRequest {
  /** Where the answer goes. */
  readonly email: string;
  /** What happens next. */
  readonly message: string;
}

/**
 * Messages to Beyond's staff, answered by email: to ask for more than a limit
 * allows, or about a paused workspace. It works while a workspace is paused or
 * has no card. The same request sent twice on one day is sent once. The key
 * needs `billing.usage`.
 *
 * @example
 * try {
 *   await beyond.sandboxes.create();
 * } catch (error) {
 *   if (!isBeyondError(error, "plan_limit") || error.limit === undefined) throw error;
 *   await beyond.supportRequests.create("We need more for a launch.", { limit: error.limit });
 * }
 */
export interface SupportRequests {
  create(
    message: string,
    options?: SupportRequestOptions,
  ): Promise<SupportRequest>;
}
