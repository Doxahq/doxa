/**
 * The wait that a `Retry-After` value asks for, in milliseconds: a number of
 * seconds or an HTTP date. Null when the value is missing or not valid.
 */
export function retryAfterMs(value: string | null, nowMs: number): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d{1,10}$/.test(text)) return Number(text) * 1000;
  // IMF-fixdate, RFC 850 or asctime: each starts with the day name.
  if (!/^[A-Za-z]{3,9},? /.test(text)) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}
