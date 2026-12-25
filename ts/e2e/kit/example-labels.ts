// Loaded before an example by `examples.test.ts`: every sandbox the example
// makes gets the test's labels, so that the test can delete what it leaves.
const labels: unknown = JSON.parse(process.env["EXAMPLE_LABELS"] ?? "{}");
/** The fields of a JSON object, and none of anything else. */
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
const send = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const makes = init?.method === "POST"
    && /\/v1\/sandboxes(\/[^/]+\/fork)?$/.test(url.pathname);
  if (!makes || typeof init.body !== "string") return send(input, init);
  const body = fields(JSON.parse(init.body));
  return send(input, {
    ...init,
    body: JSON.stringify({
      ...body,
      labels: { ...fields(body["labels"]), ...fields(labels) },
    }),
  });
};
