# Beyond SDK

Run code in Beyond sandboxes from your program: isolated Linux machines you can
fork, snapshot and pause.

> Not released yet: `@beyond.dev/sdk` on npm is a placeholder until the first release.

```sh
npm install @beyond.dev/sdk
export BEYOND_API_KEY=… # your Beyond API key
```

Save as `main.mjs`, then `node main.mjs` (Node 24 or later;
[on Node 22](https://github.com/beyondoss/sdk/tree/main/ts#readme)):

```ts
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create(); // deleted when the file ends
const { stdout } = await sandbox.exec("uname", ["-sm"]);
console.log(stdout);
```

This uses billable compute in your account.

## Where next

- **TypeScript and JavaScript:**
  [`@beyond.dev/sdk`](https://github.com/beyondoss/sdk/tree/main/ts#readme):
  files, servers, forks, secrets, builds, errors.
  [Examples](https://github.com/beyondoss/sdk/tree/main/ts/examples).
- **Python:** comes after TypeScript.
- **Lower level:**
  [`@beyond.dev/execd`](https://www.npmjs.com/package/@beyond.dev/execd), the
  protocol inside a sandbox, which this SDK is built on.
- **Contributing:**
  [CONTRIBUTING.md](https://github.com/beyondoss/sdk/blob/main/CONTRIBUTING.md).
  How the repo fits together:
  [ARCHITECTURE.md](https://github.com/beyondoss/sdk/blob/main/ARCHITECTURE.md).

[MIT](https://github.com/beyondoss/sdk/blob/main/LICENSE)
