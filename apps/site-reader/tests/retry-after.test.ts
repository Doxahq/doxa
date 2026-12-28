import { describe, expect, test } from "vitest";

import { retryAfterMs } from "../src/retry-after";

describe("retryAfterMs", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");

  test("reads seconds and HTTP dates", () => {
    expect(retryAfterMs("3", now)).toBe(3000);
    expect(retryAfterMs(" 0 ", now)).toBe(0);
    expect(retryAfterMs("Sun, 27 Dec 2026 12:00:05 GMT", now)).toBe(5000);
    expect(retryAfterMs("Sunday, 27-Dec-26 12:00:07 GMT", now)).toBe(7000);
  });

  test("gives zero for a date in the past, and null for a value it cannot read", () => {
    expect(retryAfterMs("Sun, 27 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs(null, now)).toBeNull();
    expect(retryAfterMs("-1", now)).toBeNull();
    expect(retryAfterMs("1.5", now)).toBeNull();
    expect(retryAfterMs("soon", now)).toBeNull();
  });
});
