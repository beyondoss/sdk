// What a web page gets: no client, by any door, and nothing sent. It is
// bundled as a web app's build would bundle it and run in a real browser by
// `ts/tools/runtimes/run.mts`, which also counts the requests that arrive.
import { Beyond, isBeyondError, Sandbox } from "@beyond.dev/sdk";

// The package is typed for servers, without the DOM.
declare const location: { readonly origin: string };
declare const document: { readonly body: { textContent: string } };

const made = { apiKey: "not-a-real-key", baseUrl: location.origin };

async function refusal(call: () => unknown): Promise<string> {
  try {
    await call();
    return "no error";
  } catch (error) {
    return isBeyondError(error) ? error.code : String(error);
  }
}

const answers = [
  await refusal(() => new Beyond(made)),
  await refusal(() => new Beyond()),
  await refusal(() => Sandbox.create()),
  await refusal(() => Sandbox.connect("zzzzzzzzzzzz")),
];
document.body.textContent = JSON.stringify({ answers });
