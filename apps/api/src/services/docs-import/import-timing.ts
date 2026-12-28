import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A process that died gives its imports back after this time. */
export const LEASE_MS = 3 * MINUTE;
export const LEASE_RENEWAL_MS = MINUTE;
/** The cron starts a stopped import again until it had this many runs. */
export const MAX_ATTEMPTS = 3;
/** How long the row of an expired preview still answers "this link ended". */
export const PREVIEW_ROW_RETENTION_MS = 7 * 24 * HOUR;
export const PREVIEW_LIMIT_WINDOW_MS = HOUR;
/** A comparison stores its counts more often than this, so an older one lost its process. */
export const COMPARISON_STOPPED_MS = 6 * MINUTE;
/** Longer than the largest site needs. A slow site gets a part of the comparison. */
export const COMPARISON_BUDGET_MS = 15 * MINUTE;

export function leaseFrom(now: Date): Date {
  return new Date(now.getTime() + LEASE_MS);
}

export function previewExpiryFrom(now: Date): Date {
  return new Date(now.getTime() + DOCS_IMPORT_LIMITS.previewLifetimeHours * HOUR);
}
