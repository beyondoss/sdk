// Python's words in messages and hints, as TypeScript says them.

/**
 * The words Python says another way, one entry each: what a test reads, never
 * what it means.
 */
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/\ballowed_hosts\b/g, "allowedHosts"],
  // An instance has `delete()` already, so the class's is named apart.
  [/\bdelete_by_id\(id\)/g, "delete()"],
  // The SDK's own sentence only: the API's messages say `app_id` to both.
  [/(without an|or pass) app_id\b/g, "$1 appId"],
  [/\bidempotency_key\b/g, "idempotencyKey"],
  [/\bwait_for_output\b/g, "waitForOutput"],
  [/\boutput_tail\b/g, "outputTail"],
  [/\bexit_code\b/g, "exitCode"],
  [/\bin_url\b/g, "inUrl"],
  [/\ballow_key_shaped\b/g, "allowKeyShaped"],
  [/: True\b/g, ": true"],
  [/: False\b/g, ": false"],
  // A dictionary as Python writes it, against an object.
  [
    /\{"value": \.\.\., "allowedHosts": \[\.\.\.\]\}/g,
    "{ value, allowedHosts }",
  ],
  [/\{"value": \.\.\., "secret": false\}/g, "{ value, secret: false }"],
];

export const camel = (name: string): string =>
  name.replaceAll(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

const CLASSES: Readonly<Record<string, string>> = {
  sandboxes: "Sandbox",
  snapshots: "Snapshot",
  volumes: "Volume",
  templates: "Template",
  builds: "Build",
};

/**
 * A hint or a message as TypeScript spells it: it names the same calls, on the
 * same classes, with keyword arguments.
 */
export function respell(text: string): string {
  return WORDS.reduce((said, [word, ours]) => said.replaceAll(word, ours), text)
    .replaceAll(/\bAsync(?=(?:Sandbox|Snapshot|Volume|Template|Build)\b)/g, "")
    .replaceAll(
      /\bbeyond\.(sandboxes|snapshots|volumes|templates|builds)(?=\.)/g,
      (all, plural: string) => CLASSES[plural] ?? all,
    )
    .replaceAll(
      /'([a-z]+(?:_[a-z]+)+)'/g,
      (_, name: string) => `'${camel(name)}'`,
    )
    .replaceAll(
      /\(([a-z_]+)=\.\.\.\)/g,
      (_, name: string) => `({ ${camel(name)} })`,
    )
    .replaceAll(
      /\(([a-z_]+)=(\[[^\]]*\])\)/g,
      (_, name: string, value: string) => `({ ${camel(name)}: ${value} })`,
    );
}
