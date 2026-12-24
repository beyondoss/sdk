// What the tests of a run did, for the runner to write down.

export interface TestRecord {
  readonly name: string;
  readonly file: string;
  readonly result: "pass" | "fail";
  readonly ms: number;
  /** `METHOD /path` of every call the API answered. */
  readonly calls: readonly string[];
}

export const records: TestRecord[] = [];
