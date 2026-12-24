/** A parsed JSON value as an object, or an empty one when it is something else. */
export function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

/** `values[name]`, never something every object has, such as `constructor`. */
export function own<T>(
  values: Readonly<Record<string, T>>,
  name: string,
): T | undefined {
  return Object.hasOwn(values, name) ? values[name] : undefined;
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function count(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

type Defined<T> =
  & { [K in keyof T as undefined extends T[K] ? never : K]: T[K] }
  & {
    [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<
      T[K],
      undefined
    >;
  };

/** The object without its `undefined` entries, which strict types require. */
export function defined<T extends object>(value: T): Defined<T>;
export function defined(value: object): object {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  );
}

/**
 * Words of the API, each once. Typed from the generated types, so that a word
 * the spec adds does not compile until it is here.
 */
export type Words<K extends string> = Readonly<Record<K, true>>;

export function isWord<K extends string>(
  known: Words<K>,
  value: string,
): value is K {
  return Object.hasOwn(known, value);
}

/** `value` when it is one of the words we know, otherwise `unknown`. */
export function oneOf<K extends string>(
  known: Words<K>,
  value: string,
): K | "unknown" {
  return isWord(known, value) ? value : "unknown";
}

const exactGenerations = new WeakMap<object, bigint>();

/**
 * A wire entry whose `generation` is sent exactly, also above 2^53, where a
 * number would round it. Send this very object: a copy loses it.
 */
export function withGeneration<T extends object>(
  entry: T,
  generation: bigint,
): T & { generation: number } {
  const whole = { ...entry, generation: Number(generation) };
  exactGenerations.set(whole, generation);
  return whole;
}

/** `JSON.stringify`, with the generations above written out in full. */
export function encodeJson(value: unknown): string {
  // Cannot occur in a caller's data, so only our own marks are unquoted.
  const mark = crypto.randomUUID();
  const json = JSON.stringify(
    value,
    function(this: object, key: string, child: unknown) {
      const exact = key === "generation"
        ? exactGenerations.get(this)
        : undefined;
      return exact === undefined ? child : `${mark}${exact}`;
    },
  );
  return json.replaceAll(new RegExp(`"${mark}(\\d+)"`, "g"), "$1");
}

/**
 * `JSON.parse`, except that a `generation` too long to be an exact number comes
 * back as its digits, in a string.
 */
export function parseExact(json: string): unknown {
  // Matching every string first keeps the rewrite out of strings.
  const token = /"(?:\\.|[^"\\])*"(?:(\s*:\s*)(\d{16,}))?/g;
  return JSON.parse(json.replace(
    token,
    (all: string, colon: string | undefined, digits: string | undefined) =>
      colon === undefined || !all.startsWith("\"generation\"")
        ? all
        : `"generation"${colon}"${digits}"`,
  ));
}
