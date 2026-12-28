/** A counter of free slots, with a queue of waiters in arrival order. */
class Slots {
  private free: number;
  private readonly waiters: Array<() => void> = [];

  constructor(size: number) {
    this.free = size;
  }

  async take(): Promise<void> {
    if (this.free > 0) {
      this.free -= 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  give(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.free += 1;
  }
}

export interface Pacer {
  /** Runs `task` when its origin and the call both have a free slot. */
  run<T>(origin: string, task: () => Promise<T>): Promise<T>;
}

/**
 * Limits the requests of one call: `perOrigin` at the same time to one
 * origin, and `total` in all. A task takes its origin slot first, so a task
 * that waits for its origin never holds a slot of the call.
 */
export function createPacer(limits: { perOrigin: number; total: number }): Pacer {
  const total = new Slots(limits.total);
  const origins = new Map<string, Slots>();

  return {
    async run(origin, task) {
      let slots = origins.get(origin);
      if (!slots) {
        slots = new Slots(limits.perOrigin);
        origins.set(origin, slots);
      }
      await slots.take();
      try {
        await total.take();
        try {
          return await task();
        } finally {
          total.give();
        }
      } finally {
        slots.give();
      }
    },
  };
}
