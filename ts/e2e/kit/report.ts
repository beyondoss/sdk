// What the tests of a run did, for the runner to write down.

export interface TestRecord {
  readonly name: string;
  readonly file: string;
  readonly result: "pass" | "fail" | "skip";
  readonly reason?: string;
  readonly ms: number;
  /** `METHOD /path` of every call answered; a sandbox's start with `guest `. */
  readonly calls: readonly string[];
}

export const records: TestRecord[] = [];
