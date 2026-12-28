import type { RobotsPolicy } from "./policy";

/**
 * Robots policies by origin, in isolate memory. Only settled policies live
 * here: a pending read belongs to the call that started it, and a Worker
 * must not wait on another request's I/O.
 */
export class RobotsCache {
  private readonly entries = new Map<string, { policy: RobotsPolicy; expiresAt: number }>();

  constructor(private readonly options: { ttlMs: number; maxOrigins: number }) {}

  get(origin: string, nowMs: number): RobotsPolicy | null {
    const entry = this.entries.get(origin);
    if (!entry) return null;
    if (entry.expiresAt > nowMs) return entry.policy;
    this.entries.delete(origin);
    return null;
  }

  set(origin: string, policy: RobotsPolicy, nowMs: number): void {
    this.entries.delete(origin);
    if (this.entries.size >= this.options.maxOrigins) this.evict(nowMs);
    this.entries.set(origin, { policy, expiresAt: nowMs + this.options.ttlMs });
  }

  get size(): number {
    return this.entries.size;
  }

  /** Drops the expired entries, else the oldest one. */
  private evict(nowMs: number): void {
    for (const [origin, entry] of this.entries) {
      if (entry.expiresAt <= nowMs) this.entries.delete(origin);
    }
    if (this.entries.size < this.options.maxOrigins) return;
    const oldest = this.entries.keys().next();
    if (!oldest.done) this.entries.delete(oldest.value);
  }
}
