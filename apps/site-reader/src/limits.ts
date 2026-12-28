const KB = 1024;
const MB = 1024 * KB;

export const SITE_READER_LIMITS = {
  /**
   * Addresses in one call: `SITE_READER_BATCH` of the contract. The Worker
   * imports only types from `@doxahq/docs-import`, so it keeps its own copy,
   * and a test checks that both agree.
   */
  urlsPerCall: 16,
  /** Requests at the same time to one origin, in one call. */
  perOriginConcurrency: 4,
  /** Requests at the same time in one call. */
  totalConcurrency: 8,
  /** One HTTP request, from the send to the last body byte. */
  requestTimeoutMs: 15_000,
  maxRedirects: 5,
  /** Retries after a 429 or 503. */
  maxRetries: 2,
  /** The longest Retry-After that the reader waits for. A longer one ends the read. */
  maxRetryWaitMs: 10_000,
  /** The wait when a 429 or 503 has no Retry-After, times the attempt number. */
  defaultRetryWaitMs: 1_000,
  textBytes: 8 * MB,
  fileBytes: 20 * MB,
  /**
   * All bodies of one call together. A call's results travel in one RPC
   * message, and the isolate has 128 MB. It is larger than one file, so a
   * call with one address only meets the limit of its kind.
   */
  callBytes: 24 * MB,
  robotsBytes: 500 * KB,
  robotsTtlMs: 10 * 60_000,
  robotsOrigins: 500,
  /** Rules kept from one robots.txt. More is not a real file. */
  robotsRules: 20_000,
  /** A 200 HTML answer under this size may be a challenge page. Also the bytes read of an error answer. */
  challengeBytes: 64 * KB,
  urlLength: 4_096,
} as const;
