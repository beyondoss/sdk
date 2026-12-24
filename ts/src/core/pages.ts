import type { Page, PageOptions, Paginated } from "../common.js";
import { checkOptions, pageKeys } from "./options.js";

/** A list: iterate every page, or read one with `page()`. */
export function paginated<T, P extends Page<T> = Page<T>>(
  defaults: PageOptions,
  load: (options: PageOptions) => Promise<P>,
): Paginated<T, P> {
  return {
    page: async (options = {}) => {
      checkOptions("page()", options, pageKeys);
      return await load({ ...defaults, ...options });
    },
    async *[Symbol.asyncIterator]() {
      let after = defaults.after;
      do {
        const page = await load({ ...defaults, after });
        yield* page.items;
        after = page.next;
      } while (after !== undefined);
    },
  };
}
