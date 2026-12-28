import type { SiteFetchFailure } from "@doxahq/docs-import/site";

import { readableUrl } from "./address";
import { discardBody, readBody } from "./body";
import { ByteBudget } from "./byte-budget";
import { hasChallengeHeader, isChallengePage, mayBeHtml } from "./challenge";
import { SITE_READER_LIMITS } from "./limits";
import { requestHeaders, type ReadKind } from "./request-headers";
import { retryAfterMs } from "./retry-after";

export type FetchOutcome =
  | { ok: true; finalUrl: string; contentType: string | null; bytes: Uint8Array }
  | { ok: false; status: number | null; reason: SiteFetchFailure };

export interface FetchDeps {
  fetch: (request: Request) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  /** Milliseconds since the epoch. */
  now: () => number;
  /** Web Bot Auth headers for a request, or none. */
  sign: (url: URL) => Promise<Record<string, string>>;
}

export interface FetchOneOptions {
  kind: ReadKind;
  /** Bytes of the body. */
  limit: number;
  overLimit: "fail" | "truncate";
  budget: ByteBudget;
  /** Checked for every redirect target before the reader opens it. */
  allowedByRobots: (url: URL) => Promise<boolean>;
}

type Step =
  | { type: "done"; outcome: FetchOutcome }
  | { type: "redirect"; status: number; location: string }
  | { type: "retry"; status: 429 | 503; waitMs: number | null };

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CHALLENGE_STATUSES = new Set([403, 429, 503]);

/**
 * Reads one address: follows up to `maxRedirects` redirects that pass the
 * address rules and robots.txt, retries a 429 or 503 at most `maxRetries`
 * times, and maps every other answer to a result. It never throws.
 */
export async function fetchOne(start: URL, options: FetchOneOptions, deps: FetchDeps): Promise<FetchOutcome> {
  let url = start;
  for (let hop = 0; ; hop += 1) {
    const step = await requestWithRetries(url, options, deps);
    if (step.type === "done") return step.outcome;
    if (hop >= SITE_READER_LIMITS.maxRedirects) return failure(step.status, "no_answer");
    const next = redirectTarget(step.location, url);
    if (!next) return failure(step.status, "no_answer");
    if (!(await options.allowedByRobots(next))) return failure(null, "robots");
    url = next;
  }
}

function redirectTarget(location: string, base: URL): URL | null {
  try {
    return readableUrl(new URL(location, base));
  } catch {
    return null;
  }
}

async function requestWithRetries(
  url: URL,
  options: FetchOneOptions,
  deps: FetchDeps,
): Promise<Exclude<Step, { type: "retry" }>> {
  for (let attempt = 0; ; attempt += 1) {
    const step = await requestOnce(url, options, deps);
    if (step.type !== "retry") return step;
    const finalReason: SiteFetchFailure = step.status === 429 ? "blocked" : "http_error";
    if (attempt >= SITE_READER_LIMITS.maxRetries) return done(failure(step.status, finalReason));
    const waitMs = step.waitMs ?? SITE_READER_LIMITS.defaultRetryWaitMs * (attempt + 1);
    // Coming back sooner than the site asked would be rude and likely refused.
    if (waitMs > SITE_READER_LIMITS.maxRetryWaitMs) return done(failure(step.status, finalReason));
    await deps.sleep(waitMs);
  }
}

/** One HTTP request, with the timeout over the answer and its body. */
async function requestOnce(url: URL, options: FetchOneOptions, deps: FetchDeps): Promise<Step> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SITE_READER_LIMITS.requestTimeoutMs);
  try {
    let response: Response;
    try {
      const request = new Request(url.href, {
        method: "GET",
        headers: requestHeaders(options.kind, await deps.sign(url)),
        redirect: "manual",
        signal: controller.signal,
      });
      response = await deps.fetch(request);
    } catch {
      return done(failure(null, "no_answer"));
    }
    return await readAnswer(response, url, options, controller.signal, deps);
  } finally {
    clearTimeout(timer);
  }
}

async function readAnswer(
  response: Response,
  url: URL,
  options: FetchOneOptions,
  signal: AbortSignal,
  deps: FetchDeps,
): Promise<Step> {
  const { status, headers } = response;
  const contentType = headers.get("content-type");
  const checkChallenge = options.kind !== "robots";

  if (REDIRECT_STATUSES.has(status)) {
    await discardBody(response);
    const location = headers.get("location");
    return location ? { type: "redirect", status, location } : done(failure(status, "http_error"));
  }
  if (checkChallenge && hasChallengeHeader(headers)) {
    await discardBody(response);
    return done(failure(status, "blocked"));
  }

  if (status === 200) {
    const body = await readBody(response, { limit: options.limit, overLimit: options.overLimit, budget: options.budget, signal });
    if (!body.ok) return done(failure(status, body.reason));
    const { bytes } = body;
    if (checkChallenge && bytes.byteLength < SITE_READER_LIMITS.challengeBytes && mayBeHtml(contentType) && isChallengePage(utf8(bytes))) {
      options.budget.release(bytes.byteLength);
      return done(failure(status, "blocked"));
    }
    return done({ ok: true, finalUrl: url.href, contentType, bytes });
  }

  if (checkChallenge && CHALLENGE_STATUSES.has(status) && mayBeHtml(contentType)) {
    const head = await readBody(response, {
      limit: SITE_READER_LIMITS.challengeBytes,
      overLimit: "truncate",
      budget: new ByteBudget(SITE_READER_LIMITS.challengeBytes),
      signal,
    });
    if (head.ok && isChallengePage(utf8(head.bytes))) return done(failure(status, "blocked"));
  } else {
    await discardBody(response);
  }

  if (status === 429 || status === 503) {
    return { type: "retry", status, waitMs: retryAfterMs(headers.get("retry-after"), deps.now()) };
  }
  return done(failure(status, failureOfStatus(status)));
}

function failureOfStatus(status: number): SiteFetchFailure {
  if (status === 404 || status === 410) return "not_found";
  if (status === 401 || status === 403) return "blocked";
  return "http_error";
}

function failure(status: number | null, reason: SiteFetchFailure): FetchOutcome {
  return { ok: false, status, reason };
}

function done(outcome: FetchOutcome): { type: "done"; outcome: FetchOutcome } {
  return { type: "done", outcome };
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
