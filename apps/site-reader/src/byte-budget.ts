/** The bytes that all bodies of one call may hold together. */
export class ByteBudget {
  private used = 0;

  constructor(private readonly size: number) {}

  /** Takes `count` bytes, or nothing and false when they do not fit. */
  take(count: number): boolean {
    if (this.used + count > this.size) return false;
    this.used += count;
    return true;
  }

  /** Gives back the bytes of a body that the call does not keep. */
  release(count: number): void {
    this.used = Math.max(0, this.used - count);
  }
}
