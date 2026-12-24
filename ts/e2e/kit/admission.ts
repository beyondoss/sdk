// The one thing a run shares: how many sandboxes are held at once, and how
// fast new ones and snapshots are made.

import { setTimeout as sleep } from "node:timers/promises";

interface Waiter {
  readonly sandboxes: number;
  readonly exclusive: boolean;
  readonly rank: string;
  readonly start: () => void;
}

/**
 * Lets a test start when all the sandboxes it declared are free, so that no
 * test ever holds some and waits for more. An exclusive test runs alone, and
 * so may hold more than the run's cap.
 */
export class Admission {
  readonly #cap: number;
  readonly #queue: Waiter[] = [];
  #held = 0;
  #running = 0;
  #alone = false;

  constructor(cap: number) {
    this.#cap = cap;
  }

  /**
   * Resolves with the release. Waiters go in `rank` order; one that does not
   * fit yet lets smaller ones past. Exclusive ones go last, one at a time.
   */
  enter(
    sandboxes: number,
    exclusive: boolean,
    rank: string,
  ): Promise<Disposable> {
    if (sandboxes > this.#cap && !exclusive) {
      throw new Error(
        `The test declares ${sandboxes} sandboxes and the run allows ${this.#cap}.`,
      );
    }
    return new Promise((resolve) => {
      const waiter: Waiter = {
        sandboxes,
        exclusive,
        rank,
        start: () =>
          resolve({
            [Symbol.dispose]: () => {
              this.#held -= sandboxes;
              this.#running--;
              if (exclusive) this.#alone = false;
              this.#next();
            },
          }),
      };
      const at = this.#queue.findIndex((other) => other.rank > rank);
      this.#queue.splice(at < 0 ? this.#queue.length : at, 0, waiter);
      // Every test of the run queues before the first one is let in.
      setImmediate(() => this.#next());
    });
  }

  #next(): void {
    while (!this.#alone) {
      const at = this.#queue.findIndex((each) =>
        each.exclusive
          ? this.#running === 0 && this.#queue.every((other) => other.exclusive)
          : this.#held + each.sandboxes <= this.#cap
      );
      const [next] = at < 0 ? [] : this.#queue.splice(at, 1);
      if (next === undefined) return;
      this.#held += next.sandboxes;
      this.#running++;
      this.#alone = next.exclusive;
      next.start();
    }
  }
}

/** At most `limit` of something in any minute, as the API counts it. */
export class PerMinute {
  readonly #limit: number;
  #taken: number[] = [];

  constructor(limit: number) {
    this.#limit = limit;
  }

  async take(count: number, signal: AbortSignal | undefined): Promise<void> {
    if (count > this.#limit) return; // The API's refusal is the answer.
    for (;;) {
      const now = Date.now();
      this.#taken = this.#taken.filter((at) => now - at < 60_000);
      if (this.#taken.length + count <= this.#limit) break;
      await sleep(60_000 - (now - (this.#taken[0] ?? now)), undefined, {
        signal,
      });
    }
    for (let i = 0; i < count; i++) this.#taken.push(Date.now());
  }
}
