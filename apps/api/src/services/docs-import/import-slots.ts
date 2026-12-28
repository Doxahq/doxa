/**
 * Runs few jobs at once and keeps the others waiting in order. An import holds
 * a whole repository in memory, so a process must not run many together. An
 * urgent job goes before the others that wait.
 */
export class ImportSlots {
  private active = 0;
  private readonly urgent: (() => void)[] = [];
  private readonly waiting: (() => void)[] = [];
  private readonly known = new Set<string>();

  constructor(private readonly size: number) {}

  /** Does nothing when the job already runs or waits here. */
  async run(id: string, work: () => Promise<void>, isUrgent = false): Promise<void> {
    if (this.known.has(id)) return;
    this.known.add(id);
    try {
      await this.enter(isUrgent);
      try {
        await work();
      } finally {
        this.leave();
      }
    } finally {
      this.known.delete(id);
    }
  }

  private enter(isUrgent: boolean): Promise<void> {
    if (this.active < this.size) {
      this.active += 1;
      return Promise.resolve();
    }
    const queue = isUrgent ? this.urgent : this.waiting;
    return new Promise((resolve) => queue.push(resolve));
  }

  private leave(): void {
    // The slot goes straight to the next job, so `active` stays the same.
    const next = this.urgent.shift() ?? this.waiting.shift();
    if (next) next();
    else this.active -= 1;
  }
}
