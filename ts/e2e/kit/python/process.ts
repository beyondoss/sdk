// The driver's process and the lines to and from it: one JSON message each.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { field } from "../ledger.ts";
import { SDK } from "../mode.ts";

export const PYTHON = "py/.venv/bin/python";
export const DRIVER = "py/e2e/driver.py";

type Listener = (message: unknown) => void;

const listening = new Map<string, Listener>();

/** What takes the messages of a kind. */
export function on(kind: string, listener: Listener): void {
  listening.set(kind, listener);
}

let count = 0;
/** A number no other message, reference or client of this run has. */
export const next = (): number => ++count;

const waiting = new Map<number, (answer: unknown) => void>();

export function answerTo(id: number): Promise<unknown> {
  return new Promise<unknown>((resolve) => waiting.set(id, resolve));
}

on("answer", (message) => {
  const id = Number(field(message, "id"));
  waiting.get(id)?.(message);
  waiting.delete(id);
});

let sentEnv: Readonly<Record<string, string | undefined>> | undefined;

/** The environment's changes since the last call, the key never among them. */
export function environment(): Readonly<Record<string, string | null>> {
  const now = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      name === "HOME"
      || (name.startsWith("BEYOND_") && name !== "BEYOND_API_KEY")
    ),
  );
  const before = sentEnv ?? now;
  sentEnv = now;
  const changes: Record<string, string | null> = {};
  for (const name of new Set([...Object.keys(before), ...Object.keys(now)])) {
    if (before[name] !== now[name]) changes[name] = now[name] ?? null;
  }
  return changes;
}

let child: ChildProcessWithoutNullStreams | undefined;
/** Set when the driver is gone: then every call fails at once. */
let ended: string | undefined;

export function start(): ChildProcessWithoutNullStreams {
  if (child !== undefined) return child;
  const mode = SDK === "python-sync" ? "sync" : "async";
  const driver = spawn(PYTHON, [DRIVER, mode]);
  child = driver;
  sentEnv = undefined;
  environment();
  driver.stderr.on("data", (data: Buffer) => process.stderr.write(data));
  createInterface({ input: driver.stdout }).on("line", (line) => {
    const message: unknown = JSON.parse(line);
    const listener = listening.get(String(field(message, "t")));
    if (listener === undefined) {
      throw new Error("The driver sent a message of no known kind.");
    }
    listener(message);
  });
  driver.on("exit", (code) => {
    ended = `The Python driver exited with ${code}.`;
    for (const resolve of waiting.values()) resolve({ crash: ended });
  });
  return driver;
}

/** After the last test: the driver ends when its input does, and so the run. */
export function close(): void {
  child?.stdin.end();
}

export function send(message: object): void {
  if (ended !== undefined) throw new Error(ended);
  start().stdin.write(`${JSON.stringify(message)}\n`);
}
