import type { Page, PageOptions, Paginated } from "../common.js";

/** A list: iterate every page, or read one with `page()`. */
export function paginated<T>(
  defaults: PageOptions,
  load: (options: PageOptions) => Promise<Page<T>>,
): Paginated<T> {
  return {
    page: (options) => load({ ...defaults, ...options }),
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
