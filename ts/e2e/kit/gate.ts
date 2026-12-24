/** Something to wait for, and the call that lets it happen. */
export function gate(): {
  readonly opened: Promise<void>;
  readonly open: () => void;
} {
  let resolve: (() => void) | undefined;
  const opened = new Promise<void>((done) => resolve = done);
  return { opened, open: () => resolve?.() };
}
