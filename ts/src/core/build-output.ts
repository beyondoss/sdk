// The live output of a build, and how it goes on from the stored copy.

/** Says, in the output itself, that it may repeat or miss lines. */
export const SEAM =
  "\n[beyond: the live output ended here; the stored copy follows and may repeat or miss lines]\n";

/** Enough of what was given to find its place in the stored copy. */
const KEPT = 128 * 1024;

/** How long `a`'s end that `b` starts with is, in characters. */
function overlap(a: string, b: string): number {
  const head = b.slice(0, a.length);
  // Knuth, Morris and Pratt: linear, however repetitive the output is.
  const back = new Int32Array(head.length);
  for (let i = 1, k = 0; i < head.length; i++) {
    while (k > 0 && head[i] !== head[k]) k = back[k - 1] ?? 0;
    if (head[i] === head[k]) k++;
    back[i] = k;
  }
  let k = 0;
  for (let i = a.length - head.length; i < a.length; i++) {
    while (k > 0 && (k === head.length || a[i] !== head[k])) {
      k = back[k - 1] ?? 0;
    }
    if (a[i] === head[k]) k++;
  }
  return k;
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
    const shared = overlap(this.#tail, stored);
    // Less than a line in common proves nothing.
    return stored.slice(0, shared).includes("\n")
      ? stored.slice(shared)
      : SEAM + stored;
  }
}
