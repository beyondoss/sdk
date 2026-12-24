// The arguments of the agent tools: one record says, for each, its schema, its
// type and its check, and the compiler holds them to the public input type.
import type { ToolProperty, ToolSchema } from "../tools.js";

export interface Field<T, Required extends boolean = boolean> {
  readonly property: ToolProperty;
  readonly required: Required;
  /** What it takes, for the model that got it wrong. */
  readonly expects: string;
  readonly is: (value: unknown) => value is T;
}

export type Fields<Input> = {
  readonly [K in keyof Input]-?: undefined extends Input[K]
    ? Field<Exclude<Input[K], undefined>, false>
    : Field<Input[K], true>;
};

type AnyFields = Readonly<Record<string, Field<unknown>>>;

type Kind<T> = Omit<Field<T>, "required" | "property"> & {
  readonly type: ToolProperty["type"];
};

export const text: Kind<string> = {
  type: "string",
  expects: "a string",
  is: (value): value is string => typeof value === "string",
};

export const flag: Kind<boolean> = {
  type: "boolean",
  expects: "true or false",
  is: (value): value is boolean => typeof value === "boolean",
};

export function whole(min: number): Kind<number> {
  return {
    type: "integer",
    expects: `a whole number, ${min} or more`,
    is: (value): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= min,
  };
}

export const variables: Kind<Readonly<Record<string, string>>> = {
  type: "object",
  expects: "an object whose values are strings",
  is: (value): value is Readonly<Record<string, string>> =>
    isObject(value)
    && Object.values(value).every((each) => typeof each === "string"),
};

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field<T, R extends boolean>(
  kind: Kind<T>,
  required: R,
  description: string,
): Field<T, R> {
  const { type, expects, is } = kind;
  return {
    property: {
      type,
      description,
      ...(type === "object"
        ? { additionalProperties: { type: "string" } }
        : {}),
    },
    required,
    expects,
    is,
  };
}

export function needed<T>(kind: Kind<T>, description: string): Field<T, true> {
  return field(kind, true, description);
}

export function optional<T>(
  kind: Kind<T>,
  description: string,
): Field<T, false> {
  return field(kind, false, description);
}

export function schemaOf(fields: AnyFields): ToolSchema {
  const entries = Object.entries(fields);
  return {
    type: "object",
    properties: Object.fromEntries(
      entries.map(([name, each]) => [name, { ...each.property }]),
    ),
    required: entries.filter(([, each]) => each.required).map(([name]) => name),
    additionalProperties: false,
  };
}

/** What is wrong with `input`, in words a model can act on. */
export function problem(
  fields: AnyFields,
  input: unknown,
): string | undefined {
  const names = Object.keys(fields).join(", ");
  if (!isObject(input)) return `Give an object with any of: ${names}.`;
  const given = new Map(Object.entries(input));
  for (const name of given.keys()) {
    if (!Object.hasOwn(fields, name)) {
      return `There is no ${JSON.stringify(name)}. The inputs are: ${names}.`;
    }
  }
  for (const [name, each] of Object.entries(fields)) {
    const value: unknown = given.get(name);
    if (value === undefined) {
      if (each.required) return `${name} is missing: ${each.expects}.`;
    } else if (!each.is(value)) {
      return `${name} must be ${each.expects}${
        each.required ? "" : ", or left out"
      }.`;
    }
  }
  return undefined;
}

/** Whether `input` is what `fields` take. */
export function fits<Input>(
  fields: Fields<Input> & AnyFields,
  input: unknown,
): input is Input {
  return problem(fields, input) === undefined;
}
