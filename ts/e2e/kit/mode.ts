// Which SDK the tests drive: `SDK=ts|python|python-sync`, TypeScript if unset.
const asked = process.env["SDK"] ?? "ts";
if (asked !== "ts" && asked !== "python" && asked !== "python-sync") {
  throw new Error(`SDK must be ts, python or python-sync, not ${asked}.`);
}
export const SDK = asked;
export const PYTHON = SDK !== "ts";
