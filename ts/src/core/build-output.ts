// The live output of a build, and how it goes on from the stored copy.

/** Says, in the output itself, that it may repeat or miss lines. */
export const SEAM =
  "\n[beyond: the live output ended here; the stored copy follows and may repeat or miss lines]\n";

/** Enough of what was given to find its place in the stored copy. */
const KEPT = 128 * 1024;

/**
 * The copy's first line, itself cut anywhere, and the next that says anything.
 * Less can be found by chance: a copy that starts at a line break starts like
 * any end of a line.
 */
const PROOF = /^[^\n]*\n+[^\n]+\n/;

/**
 * What of a cut stored copy comes after `given`: all that follows the longest
 * end of `given` that the copy starts with. An end that does not hold the
 * copy's `PROOF` proves nothing: `undefined`.
 */
function following(given: string, stored: string): string | undefined {
  const [proof] = PROOF.exec(stored) ?? [];
  if (proof === undefined) return undefined;
  for (
    let at = given.indexOf(proof, Math.max(0, given.length - stored.length));
    at >= 0;
    at = given.indexOf(proof, at + 1)
  ) {
    if (stored.startsWith(given.slice(at))) {
      return stored.slice(given.length - at);
    }
  }
  return undefined;
}

/** What was already given, as far as joining needs it. */
export class Given {
  #tail = "";
  #length = 0;
  #lines = 0;
  #partial = 0;

  add(text: string): void {
    this.#length += text.length;
    this.#tail = (this.#tail + text).slice(-KEPT);
    const last = text.lastIndexOf("\n");
    if (last < 0) {
      this.#partial += text.length;
      return;
    }
    this.#partial = text.length - last - 1;
    for (
      let at = text.indexOf("\n");
      at >= 0;
      at = text.indexOf("\n", at + 1)
    ) {
      this.#lines++;
    }
  }

  get nothing(): boolean {
    return this.#length === 0;
  }

  /**
   * What of the stored copy comes after what was given. Uncut, it is the whole
   * output with secrets masked, so lines are counted: masking changes none.
   * Cut, the place is found by matching text, and where it cannot be, `SEAM`
   * says so.
   */
  rest(stored: string, truncated: boolean): string {
    if (this.nothing) return stored;
    if (!truncated) {
      let at = 0;
      for (let line = 0; line < this.#lines; line++) {
        const next = stored.indexOf("\n", at);
        if (next < 0) return SEAM + stored;
        at = next + 1;
      }
      return stored.slice(at + this.#partial);
    }
    return following(this.#tail, stored) ?? SEAM + stored;
  }
}
