// The tests Python is not run against, by name, each with why.

import { SDK } from "../mode.ts";

const POSITIONAL = "Python takes keyword arguments, not an options object";
const CANCELLED =
  "a cancelled Python call raises CancelledError, never outcome_unknown: a note on it names the job";
const UNREAD =
  "Python leaves an iterator it never read alone: TypeScript cancels it";

export const NOT_FOR_PYTHON: ReadonlyMap<string, string> = new Map([
  // Most such tests are skipped by the call that takes the signal. This one
  // leaves that call to reject while it waits for something else.
  ...(SDK === "python-sync"
    ? [[
      "a restart during another one sends its own after it",
      "the sync client cannot be cancelled: only Ctrl-C stops it",
    ], [
      "a follow with nothing to say goes on, and shows a gap",
      "the sync client cannot be cancelled: only Ctrl-C stops it",
    ]] as const
    : []),
  ["an abort whose stop is not confirmed names the job", CANCELLED],
  ["an aborted start whose answer is lost is outcome_unknown", CANCELLED],
  ["an aborted start whose answer never comes is outcome_unknown", CANCELLED],
  ["a mistake sends nothing, and an abort throws its reason", UNREAD],
  ["a stream left early, either way, is closed", UNREAD],
  [
    "output can be read in a bounded piece, and waited for without it",
    "it reads with the TypeScript engine under `sandbox.engine`: Python's is another package",
  ],
  [
    "the same ID started again is another job, with another mark",
    "Python has no job.mark: the job's cursor carries it",
  ],
  [
    "endless retries are allowed",
    "Python's max_retries is an int, on purpose: no infinity",
  ],
  [
    "a host with an xn-- label that is none is refused before anything is sent",
    "Python leaves such a label to the API, which refuses it before anything is stored",
  ],
  [
    "in a web page no client is made, and nothing is sent",
    "Python does not run in a web page",
  ],
  ["create with a string: what is not known is refused", POSITIONAL],
  [
    "a date that is not one is bad input",
    "Python has no datetime that is not one",
  ],
  ["create with null: what is not known is refused", POSITIONAL],
  ["a signal where options go: what is not known is refused", POSITIONAL],
]);
