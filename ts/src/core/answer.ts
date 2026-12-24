// What the platform answers is checked before the SDK reads it: every field is
// `unknown` until then, and a missing or wrong one is `protocol`, naming it.
import { BeyondError } from "../errors.js";
import { record } from "./json.js";

/** `value` as a `T`, or a `protocol` error naming the field `at`. */
export interface Check<T> {
  (value: unknown, at?: string): T;
}

/** A field the spec lets the API leave out. */
export interface Optional<T> extends Check<T | undefined> {
  readonly optional: true;
}

function wrong(at: string | undefined, expected: string): never {
  throw new BeyondError(
    "protocol",
    `The API's answer is not as expected: ${
      at ?? "the body"
    } should be ${expected}.`,
  );
}

export const str: Check<string> = (value, at) =>
  typeof value === "string" ? value : wrong(at, "a string");

export const num: Check<number> = (value, at) =>
  typeof value === "number" ? value : wrong(at, "a number");

export const bool: Check<boolean> = (value, at) =>
  typeof value === "boolean" ? value : wrong(at, "true or false");

export const time: Check<string> = (value, at) =>
  typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : wrong(at, "a time");

export const scalar: Check<string | number | boolean> = (value, at) =>
  typeof value === "string" || typeof value === "number"
    || typeof value === "boolean"
    ? value
    : wrong(at, "a number, a string or true or false");

export function optional<T>(check: Check<T>): Optional<T> {
  return Object.assign(
    (value: unknown, at?: string) =>
      value === undefined || value === null ? undefined : check(value, at),
    { optional: true } as const,
  );
}

export function nullable<T>(check: Check<T>): Check<T | null> {
  return (value, at) => value === null ? null : check(value, at);
}

export function list<T>(item: Check<T>): Check<T[]> {
  return (value, at) =>
    Array.isArray(value)
      ? value.map((entry: unknown, index) =>
        item(entry, `${at ?? "the body"}[${index}]`)
      )
      : wrong(at, "a list");
}

function fields(value: unknown, at: string | undefined) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? record(value)
    : wrong(at, "an object");
}

const within = (at: string | undefined, name: string) =>
  at === undefined ? name : `${at}.${name}`;

export function map<T>(item: Check<T>): Check<Record<string, T>> {
  return (value, at) =>
    Object.fromEntries(
      Object.entries(fields(value, at)).map((
        [name, entry],
      ) => [name, item(entry, within(at, name))]),
    );
}

/** A check for every field of `T`, optional exactly where `T` is. */
export type Shape<T> = {
  readonly [K in keyof T]-?: Partial<Pick<T, K>> extends Pick<T, K>
    ? Optional<Exclude<T[K], undefined>>
    : Check<T[K]>;
};

/** An object with these fields. Fields the SDK does not know are dropped. */
export function object<T extends object>(shape: Shape<T>): Check<T>;
export function object(
  shape: Readonly<Record<string, Check<unknown>>>,
): Check<object> {
  return (value, at) => {
    const given = fields(value, at);
    return Object.fromEntries(
      Object.entries(shape).flatMap(([name, check]) => {
        const checked = check(given[name], within(at, name));
        return checked === undefined ? [] : [[name, checked]];
      }),
    );
  };
}
