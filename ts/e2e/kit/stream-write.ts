// Run as a process of its own, so that its memory is the write's and no other
// test's: writes a stream of `mebibytes` to `path` and prints what it took.
//
//   node stream-write.ts <sandbox id> <path> <mebibytes>
import { Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createHash, randomFillSync } from "node:crypto";

const [id, path, mebibytes] = process.argv.slice(2);
assert.ok(id !== undefined && path !== undefined && mebibytes !== undefined);
const sandbox = await Sandbox.connect(id);
// What one write loads and opens is there before the measure begins.
await sandbox.files.write(path, new Blob(["warm"]).stream());
const before = process.memoryUsage().rss;
let peak = before;
const sample = () => {
  peak = Math.max(peak, process.memoryUsage().rss);
};
const timer = setInterval(sample, 5);
const hash = createHash("sha256");
let left = Number(mebibytes);
const written = await sandbox.files.write(
  path,
  new ReadableStream<Uint8Array>({
    pull(controller) {
      sample();
      if (left-- === 0) {
        controller.close();
        return;
      }
      const chunk = new Uint8Array(1024 * 1024);
      randomFillSync(chunk);
      hash.update(chunk);
      controller.enqueue(chunk);
    },
  }),
);
sample();
clearInterval(timer);
console.log(JSON.stringify({
  grew: peak - before,
  size: written.size,
  digest: hash.digest("hex"),
}));
