const first = [
  "amber",
  "brisk",
  "calm",
  "eager",
  "lucid",
  "quiet",
  "swift",
  "bold",
];
const second = [
  "otter",
  "heron",
  "maple",
  "comet",
  "delta",
  "falcon",
  "cedar",
  "harbor",
];

/**
 * A readable sandbox name, the same for the same idempotency key, so that
 * running a program again with its key sends the same request. Not with
 * `envVars`: they are encrypted afresh in each process, so the request differs.
 */
export async function readableName(key: string): Promise<string> {
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  );
  const [a = 0, b = 0, ...rest] = hash;
  const tail = rest.slice(0, 4).map((byte) =>
    byte.toString(16).padStart(2, "0")
  );
  return `${first[a % first.length]}-${second[b % second.length]}-${
    tail.join("")
  }`;
}
