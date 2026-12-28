import type { SiteBytesResult, SiteFetchError, SiteTextResult } from "@doxahq/docs-import/site";

import { readableUrl } from "./address";
import { ByteBudget } from "./byte-budget";
import { fetchOne, type FetchDeps, type FetchOutcome } from "./fetch-one";
import { SITE_READER_LIMITS } from "./limits";
import { createPacer } from "./pacer";
import type { RobotsCache } from "./robots/cache";
import { createRobotsGate, type RobotsGate } from "./robots/gate";
import { robotsPolicyOf } from "./robots/policy";

export interface ReaderDeps extends FetchDeps {
  robotsCache: RobotsCache;
}

type PageKind = "text" | "bytes";

export function readTexts(urls: unknown, deps: ReaderDeps): Promise<SiteTextResult[]> {
  return readAll(urls, "text", deps, (url, outcome) =>
    outcome.ok
      ? { ok: true, url, finalUrl: outcome.finalUrl, contentType: outcome.contentType, body: decodeText(outcome.bytes, outcome.contentType) }
      : errorOf(url, outcome),
  );
}

export function readFiles(urls: unknown, deps: ReaderDeps): Promise<SiteBytesResult[]> {
  return readAll(urls, "bytes", deps, (url, outcome) =>
    outcome.ok
      ? { ok: true, url, finalUrl: outcome.finalUrl, contentType: outcome.contentType, bytes: outcome.bytes }
      : errorOf(url, outcome),
  );
}

/**
 * Reads every address of one call and keeps their order. It throws only for
 * a call that breaks the contract (not a list of strings, or too many). An
 * address that the reader may not open fails with `no_answer`.
 */
async function readAll<Result>(
  input: unknown,
  kind: PageKind,
  deps: ReaderDeps,
  toResult: (url: string, outcome: FetchOutcome) => Result,
): Promise<Result[]> {
  const urls = checkUrls(input);
  const pacer = createPacer({ perOrigin: SITE_READER_LIMITS.perOriginConcurrency, total: SITE_READER_LIMITS.totalConcurrency });
  const budget = new ByteBudget(SITE_READER_LIMITS.callBytes);
  const robots = createCallRobotsGate(deps);
  const limit = kind === "text" ? SITE_READER_LIMITS.textBytes : SITE_READER_LIMITS.fileBytes;

  return Promise.all(
    urls.map(async (text) => {
      const url = readableUrl(text);
      if (!url) return toResult(text, { ok: false, status: null, reason: "no_answer" });
      const outcome = await pacer.run(url.origin, async (): Promise<FetchOutcome> => {
        if (!(await robots.allows(url))) return { ok: false, status: null, reason: "robots" };
        return fetchOne(url, { kind, limit, overLimit: "fail", budget, allowedByRobots: (next) => robots.allows(next) }, deps);
      });
      return toResult(text, outcome);
    }),
  );
}

function createCallRobotsGate(deps: ReaderDeps): RobotsGate {
  return createRobotsGate({
    cache: deps.robotsCache,
    now: deps.now,
    load: async (origin) => {
      const outcome = await fetchOne(
        new URL("/robots.txt", origin),
        {
          kind: "robots",
          limit: SITE_READER_LIMITS.robotsBytes,
          // RFC 9309, 2.5: read at least 500 KiB, and ignore what follows.
          overLimit: "truncate",
          budget: new ByteBudget(SITE_READER_LIMITS.robotsBytes),
          allowedByRobots: async () => true,
        },
        deps,
      );
      return robotsPolicyOf(outcome);
    },
  });
}

function checkUrls(input: unknown): string[] {
  if (!Array.isArray(input) || !input.every((item): item is string => typeof item === "string")) {
    throw new TypeError("The site reader takes a list of addresses.");
  }
  if (input.length > SITE_READER_LIMITS.urlsPerCall) {
    throw new RangeError(`The site reader takes at most ${SITE_READER_LIMITS.urlsPerCall} addresses a call.`);
  }
  return input;
}

function errorOf(url: string, outcome: Extract<FetchOutcome, { ok: false }>): SiteFetchError {
  return { ok: false, url, status: outcome.status, reason: outcome.reason };
}

/** The charset of the answer when the runtime knows it, else UTF-8. */
function decodeText(bytes: Uint8Array, contentType: string | null): string {
  const charset = /;\s*charset\s*=\s*"?([\w.:-]{1,40})"?/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
