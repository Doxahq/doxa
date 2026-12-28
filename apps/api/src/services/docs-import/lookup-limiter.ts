export interface LookupLimits {
  perClient: number;
  windowMs: number;
  /** Lookups that run at the same time in this process. */
  maxActive: number;
}

/**
 * Limits work that a visitor without an account can ask for. It counts in this
 * process only: the count is a brake, not a quota.
 */
export class LookupLimiter {
  private active = 0;
  private readonly started = new Map<string, number[]>();

  constructor(
    private readonly limits: LookupLimits,
    private readonly now: () => number = Date.now,
  ) {}

  /** Null when a limit is reached. */
  async run<T>(client: string, work: () => Promise<T>): Promise<T | null> {
    const since = this.now() - this.limits.windowMs;
    // Also drops the clients that are gone, so the map stays small.
    for (const [key, times] of this.started) {
      const recent = times.filter((time) => time > since);
      if (recent.length > 0) this.started.set(key, recent);
      else this.started.delete(key);
    }
    const own = this.started.get(client) ?? [];
    if (own.length >= this.limits.perClient || this.active >= this.limits.maxActive) return null;
    this.started.set(client, [...own, this.now()]);
    this.active += 1;
    try {
      return await work();
    } finally {
      this.active -= 1;
    }
  }
}
